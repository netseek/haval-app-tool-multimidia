package br.com.redesurftank.havalshisuku.projectors

import android.graphics.Rect
import android.graphics.SurfaceTexture
import android.net.LocalServerSocket
import android.net.LocalSocket
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.util.Log
import android.view.Gravity
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.widget.FrameLayout
import br.com.redesurftank.havalshisuku.diagnostics.ClusterPersistentEventLogger
import br.com.redesurftank.havalshisuku.managers.ServiceManager
import br.com.redesurftank.havalshisuku.models.ServiceManagerEventType
import br.com.redesurftank.havalshisuku.navigation.CarPlayClusterStreamProtocol
import br.com.redesurftank.havalshisuku.streams.CarPlayHubMap
import java.io.DataInputStream
import java.io.OutputStream
import java.lang.ref.WeakReference
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The CarPlay map on display 3: receives the cluster stream from the helper inside com.ts.carplay,
 * decodes it and draws it under the theme, above the native masks, like [AaClusterVideoHost] does for
 * Android Auto. Whether it is wanted is CarPlayClusterController's decision.
 *
 * The phone streams 1920x720, the panel's own size, so there is no crop or shift. The visible window and
 * the dark side fades (the map sits behind the theme's panels) are Android Auto's; the stream's safe area
 * (CarPlayClusterHelperManager) keeps the car and the labels between them.
 */
object CarPlayClusterVideoHost {
    private const val TAG = "CarPlayClusterVideo"
    private const val MAP_FADE_MS = 300L

    private val main = Handler(Looper.getMainLooper())
    private val started = AtomicBoolean(false)
    private val writer = Executors.newSingleThreadExecutor { task ->
        Thread(task, "CarPlayClusterCommands").apply { isDaemon = true }
    }

    // Main thread.
    private var parentRef: WeakReference<FrameLayout>? = null
    private var aboveRef: WeakReference<View>? = null
    private var layer: AaClusterVideoHost.MapLayer? = null
    private var textureView: TextureView? = null
    private var rightFade: View? = null
    private var surface: Surface? = null
    private var wanted = false
    private var nativeCardShown = false
    private var restartAllowedAtMs = 0L

    /** Frames are on screen. */
    @Volatile
    var live = false
        private set

    // Reader thread publishes, main thread reads.
    @Volatile private var config: CarPlayClusterStreamProtocol.Config? = null
    @Volatile private var decoder: CarPlayClusterDecoder? = null
    @Volatile private var client: LocalSocket? = null

    // ---- Helper link -------------------------------------------------------------------------

    /** The map view while frames are on screen, for the card's frost (ClusterCardFrost). Main thread. */
    internal fun frostSource(): TextureView? = textureView?.takeIf { wanted && live }

    /** PerfSwitches "map": hide only the view, so its frames stop redrawing the window. Main thread. */
    internal fun applyPerfSwitch() {
        val view = textureView ?: return
        val visible = if (br.com.redesurftank.havalshisuku.diagnostics.PerfSwitches.map()) View.VISIBLE else View.INVISIBLE
        if (view.visibility != visible) view.visibility = visible
    }

    /** Opens the socket the helper connects to. Safe to call more than once. */
    fun start() {
        if (!started.compareAndSet(false, true)) return
        Thread({ serve() }, "CarPlayClusterLink").apply { isDaemon = true }.start()
    }

    private fun serve() {
        while (true) {
            try {
                val server = LocalServerSocket(CarPlayClusterStreamProtocol.SOCKET_NAME)
                while (true) {
                    val socket = server.accept()
                    if (socket.peerCredentials?.uid != Process.SYSTEM_UID) {
                        Log.w(TAG, "link refused uid=${socket.peerCredentials?.uid}")
                        runCatching { socket.close() }
                        continue
                    }
                    read(socket)
                }
            } catch (failure: Exception) {
                Log.e(TAG, "link server failed", failure)
                try { Thread.sleep(5_000) } catch (_: InterruptedException) { return }
            }
        }
    }

    private fun read(socket: LocalSocket) {
        event("link", "open" to true)
        client = socket
        var frames = 0L
        try {
            val input = DataInputStream(socket.inputStream.buffered(256 * 1024))
            val head = ByteArray(CarPlayClusterStreamProtocol.HEADER_SIZE)
            var payload = ByteArray(256 * 1024)
            while (true) {
                input.readFully(head)
                val header = CarPlayClusterStreamProtocol.header(head) ?: break
                if (payload.size < header.length) payload = ByteArray(header.length + header.length / 2)
                input.readFully(payload, 0, header.length)
                when (header.type) {
                    CarPlayClusterStreamProtocol.TYPE_CONFIG -> {
                        val next = CarPlayClusterStreamProtocol.config(payload, header.length)
                        event("config", "width" to (next?.width ?: -1), "height" to (next?.height ?: -1))
                        onConfig(next)
                    }
                    CarPlayClusterStreamProtocol.TYPE_FRAME -> if (header.length > 8) {
                        frames++
                        val at = CarPlayClusterStreamProtocol.int64(payload, 0)
                        CarPlayHubMap.feed(payload, 8, header.length - 8, at) // first: feed() rewrites payload
                        decoder?.feed(payload, 8, header.length - 8, at)
                    }
                    CarPlayClusterStreamProtocol.TYPE_STOP -> {
                        event("stream_stop", "frames" to frames)
                        onConfig(null)
                    }
                }
            }
        } catch (_: Exception) {
            // The host died or closed the stream.
        }
        client = null
        runCatching { socket.close() }
        event("link", "open" to false, "frames" to frames)
        onConfig(null)
    }

    private fun onConfig(next: CarPlayClusterStreamProtocol.Config?) {
        if (next != null && next.sameAs(config)) return
        config = next
        CarPlayHubMap.onConfig(next)
        main.post { syncDecoder(restart = true) }
    }

    fun requestKeyFrame() {
        writer.execute {
            runCatching {
                val out: OutputStream = client?.outputStream ?: return@runCatching
                out.write(CarPlayClusterStreamProtocol.COMMAND_KEY_FRAME)
                out.flush()
            }
        }
    }

    // ---- Decoder (main thread) ---------------------------------------------------------------

    private fun syncDecoder(restart: Boolean = false) {
        val current = decoder
        val target = surface
        val setup = config
        val shouldRun = wanted && target != null && setup != null
        if (current != null && (restart || !shouldRun)) {
            decoder = null
            current.stop() // its release runs syncDecoder again
            setLive(false)
            return
        }
        if (!shouldRun || current != null || releasing > 0) return
        val now = android.os.SystemClock.elapsedRealtime()
        if (now < restartAllowedAtMs) {
            main.postDelayed({ syncDecoder() }, restartAllowedAtMs - now)
            return
        }
        releasing++
        lateinit var next: CarPlayClusterDecoder
        next = CarPlayClusterDecoder(
            target!!, setup!!, { requestKeyFrame() },
            onFirstFrame = { main.post { if (decoder === next) setLive(true) } },
            onFailed = { failure ->
                event("decoder_failed", "error" to failure.toString().take(160))
                main.post {
                    if (decoder === next) decoder = null
                    setLive(false)
                }
                restartAllowedAtMs = android.os.SystemClock.elapsedRealtime() + 3_000L
            },
            onReleased = {
                main.post {
                    releasing--
                    retiredSurfaces.forEach { it() }
                    retiredSurfaces.clear()
                    syncDecoder()
                }
            }
        )
        decoder = next
        next.start()
        event("decoder_start", "width" to setup.width, "height" to setup.height)
    }

    /** Decoders created and not yet released: at most one, so surfaces are never shared. */
    private var releasing = 0
    /** Surfaces whose view is gone, released once no decoder can still draw into them. */
    private val retiredSurfaces = mutableListOf<() -> Unit>()

    // ---- View (main thread) ------------------------------------------------------------------

    /** Hosts the map in [parent], directly above [above] (the native masks) when it is a child of it. */
    fun attachParent(parent: FrameLayout, above: View?) {
        if (parentRef?.get() !== parent) detachParent()
        parentRef = WeakReference(parent)
        aboveRef = above?.let { WeakReference(it) }
        if (wanted) show()
    }

    fun detachParent() {
        val parent = parentRef?.get()
        layer?.let { parent?.removeView(it) } // destroys the texture: the listener stops the decoder
        layer = null
        textureView = null
        rightFade = null
        parentRef = null
        aboveRef = null
    }

    /** Any thread. */
    fun setWanted(value: Boolean) {
        main.post {
            if (wanted == value) return@post
            wanted = value
            if (value) show() else hide()
        }
    }

    /** The visible window follows the car's native card, like Android Auto's map. Main thread. */
    fun setNativeCardShown(shown: Boolean) {
        nativeCardShown = shown
        applyWindow()
    }

    private fun show() {
        val parent = parentRef?.get() ?: return
        val view = layer ?: create(parent)
        view.animate().cancel()
        view.alpha = if (live) 1f else 0f
        view.visibility = View.VISIBLE
        applyWindow()
        syncDecoder()
    }

    private fun hide() {
        val view = layer
        if (view == null) {
            syncDecoder()
            return
        }
        // Fade the last frame out, then stop decoding; show() cancels this if it comes back.
        view.animate().alpha(0f).setDuration(MAP_FADE_MS).withEndAction {
            if (!wanted) {
                view.visibility = View.GONE
                syncDecoder()
            }
        }.start()
    }

    private fun setLive(value: Boolean) {
        if (live == value) return
        live = value
        event("live", "live" to value)
        if (wanted) layer?.animate()?.alpha(if (value) 1f else 0f)?.setDuration(MAP_FADE_MS)?.start()
        runCatching {
            ServiceManager.getInstance().dispatchServiceManagerEvent(ServiceManagerEventType.CARPLAY_CLUSTER_SURFACE, value)
        }
    }

    private fun applyWindow() {
        val view = textureView ?: return
        val bounds = AaClusterVideoHost.mapBounds()
        val clip = Rect(bounds[0], bounds[1], bounds[2], bounds[3])
        if (view.clipBounds != clip) view.clipBounds = clip
        layer?.setEdgeFade(if (nativeCardShown) clip.right else -1)
        // On the native card the map already stops before the right panel.
        rightFade?.visibility = if (nativeCardShown) View.GONE else View.VISIBLE
    }

    private fun create(parent: FrameLayout): AaClusterVideoHost.MapLayer {
        val match = FrameLayout.LayoutParams.MATCH_PARENT
        val texture = TextureView(parent.context).apply {
            layoutParams = FrameLayout.LayoutParams(match, match, Gravity.FILL)
            isOpaque = false
            surfaceTextureListener = TextureListener()
        }
        val created = AaClusterVideoHost.MapLayer(parent.context).apply {
            layoutParams = FrameLayout.LayoutParams(match, match)
            alpha = 0f
            addView(texture)
            val black = 0xFF000000.toInt()
            addView(AaClusterVideoHost.fade(parent.context, 0, AaClusterVideoHost.LEFT_FADE_WIDTH,
                intArrayOf(black, black, 0)).apply { visibility = View.VISIBLE })
            rightFade = AaClusterVideoHost.fade(parent.context, AaClusterVideoHost.RIGHT_FADE_LEFT,
                AaClusterVideoHost.PANEL_WIDTH - AaClusterVideoHost.RIGHT_FADE_LEFT, intArrayOf(0, black, black))
                .also { addView(it) }
        }
        textureView = texture
        layer = created
        val above = aboveRef?.get()?.let { parent.indexOfChild(it) } ?: -1
        parent.addView(created, above + 1)
        return created
    }

    private class TextureListener : TextureView.SurfaceTextureListener {
        private var mine: Surface? = null

        override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
            val created = Surface(texture)
            mine = created
            surface = created
            syncDecoder(restart = decoder != null)
        }

        override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) = Unit

        override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
            val retiring = mine
            mine = null
            if (surface === retiring) surface = null
            val release = {
                retiring?.release()
                texture.release()
            }
            if (releasing == 0) {
                release()
            } else {
                // A decoder may still be drawing: keep the texture until it is released.
                retiredSurfaces.add(release)
                syncDecoder()
            }
            return false
        }

        override fun onSurfaceTextureUpdated(texture: SurfaceTexture) = Unit
    }

    private fun event(kind: String, vararg values: Pair<String, Any>) {
        Log.w(TAG, "$kind ${values.joinToString(" ") { "${it.first}=${it.second}" }}")
        ClusterPersistentEventLogger.log("carplay_cluster_video", mapOf<String, Any>("kind" to kind) + values)
    }
}
