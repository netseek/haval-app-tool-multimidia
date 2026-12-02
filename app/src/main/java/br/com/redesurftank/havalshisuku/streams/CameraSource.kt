package br.com.redesurftank.havalshisuku.streams

import android.content.ComponentName
import android.content.Context
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.util.Log
import br.com.redesurftank.havalshisuku.BuildConfig
import rikka.shizuku.Shizuku
import java.io.BufferedInputStream
import java.io.DataInputStream
import java.io.IOException
import java.util.concurrent.ArrayBlockingQueue

/**
 * Producer for [StreamProtocol.STREAM_CAMERA]: runs [CameraFeedService] (root, via Shizuku) only
 * while someone is attached, and hands its frames to [GlFanout].
 *
 * Lifecycle, all decided on the main thread, every binder call serialized on [ctl]:
 *  - start: bind the root service if needed, then open the stream.
 *  - stop ([STOP_GRACE_MS] after the last viewer, so a widget being resized or moved does not
 *    restart qcarcam): close the stream. The service stays bound.
 *  - unbind only after [UNBIND_IDLE_MS] with nobody watching.
 * Keeping the binding is the fix for what was measured on the car 2026-11-24: unbinding on every
 * stop and rebinding 0.1 s later handed back the dying service (DeadObjectException), and a kill
 * landing in that window orphaned a qcarcam_test that kept the camera.
 */
class CameraSource(
    private val context: Context,
    private val fanout: GlFanout,
    private val onState: (Int) -> Unit,
) {
    private val main = Handler(Looper.getMainLooper())
    private val ctl: Handler by lazy { Handler(HandlerThread("impulse-cam-ctl").apply { start() }.looper) }
    private var connection: ServiceConnection? = null
    @Volatile private var service: ICameraFeedService? = null
    @Volatile private var reader: Thread? = null
    @Volatile private var stream: ParcelFileDescriptor? = null
    private var wanted = false
    /** qcarcam keeps every Nth frame of its 30: 1 for viewers above 15 fps, else 2. */
    private var wantEvery = FULL_RATE
    /** The rate the open stream was started with; a change reopens it. */
    private var openEvery = 0
    /** An open is queued or running on [ctl]; do not queue another. */
    private var opening = false

    /** Frame arrays in flight between the reader and the GL thread; a frame is dropped when all are busy. */
    private val pool = ArrayBlockingQueue<ByteArray>(POOL_SIZE)
    @Volatile private var poolAllocated = 0

    /** Can this unit and this Impulse serve the camera at all right now? */
    fun available(): Boolean = CameraFeedService.supported() && shizukuReady()

    /**
     * {@code fps}: the fastest viewer's cap (ImpulseHubService.cameraFps). Above 15 the dump runs at
     * the source's full 30, which roughly doubles this side's cost (the dump, the RGBA pump and the
     * upload) - NOT YET MEASURED ON THE CAR at 30. No argument (the retries below) keeps the rate.
     */
    fun start(fps: Int = -1) {
        wanted = true
        // Always the source's full rate (owner, 2026-12-02): each output takes what it needs
        // (GlFanout caps it), so a viewer coming or going never reopens qcarcam. Following the
        // fastest viewer did, and every reopen froze the pictures and the recording for 0.6-1.7 s
        // (4 times in 11 minutes of driving, 2026-12-02). Cost: the 30 fps camera path (~26 % of a
        // core instead of ~14 %) whenever anything watches, the recording included.
        wantEvery = FULL_RATE
        main.removeCallbacks(stopNow)
        main.removeCallbacks(unbindNow)
        if (!available()) {
            onState(StreamProtocol.STATE_UNAVAILABLE)
            return
        }
        when {
            connection == null -> bind()
            service != null && reader == null -> openStream()
            // Streaming at another rate: reopen. The root side's open() closes the old qcarcam first.
            service != null && reader != null && openEvery != wantEvery && !opening -> {
                closeStream()
                openStream()
            }
            // else: bound and streaming, or the binding is still coming (onServiceConnected opens).
        }
    }

    fun stopSoon() {
        wanted = false
        main.removeCallbacks(stopNow)
        main.postDelayed(stopNow, STOP_GRACE_MS)
    }

    private val stopNow = Runnable {
        if (wanted) return@Runnable
        closeStream()
        val svc = service
        if (svc != null) ctl.post { runCatching { svc.close() } }
        onState(if (available()) StreamProtocol.STATE_AVAILABLE else StreamProtocol.STATE_UNAVAILABLE)
        main.removeCallbacks(unbindNow)
        main.postDelayed(unbindNow, UNBIND_IDLE_MS)
    }

    private val unbindNow = Runnable {
        if (wanted) return@Runnable
        val svc = service
        val conn = connection ?: return@Runnable
        service = null
        connection = null
        ctl.post {
            runCatching { svc?.close() }
            main.post { runCatching { Shizuku.unbindUserService(args(), conn, true) } }
        }
        Log.w(TAG, "camera feed service released after idle")
    }

    private fun bind() {
        val conn = object : ServiceConnection {
            override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
                if (connection !== this) return
                service = ICameraFeedService.Stub.asInterface(binder)
                if (wanted) openStream()
            }

            override fun onServiceDisconnected(name: ComponentName?) {
                if (connection !== this) return
                service = null
                connection = null
                closeStream()
                // Shizuku restarted or the root process died: try again while still wanted.
                if (wanted) main.postDelayed({ if (wanted && connection == null) start() }, RETRY_MS)
            }
        }
        connection = conn
        try {
            Log.w(TAG, "binding camera feed service")
            Shizuku.bindUserService(args(), conn)
        } catch (t: Throwable) {
            Log.w(TAG, "camera feed bind failed", t)
            connection = null
            onState(StreamProtocol.STATE_UNAVAILABLE)
        }
    }

    /** Main thread. The open runs on [ctl], so it always follows a close queued before it. */
    private fun openStream() {
        val svc = service ?: return
        if (opening || reader != null) return
        opening = true
        val every = wantEvery
        ctl.post {
            val pfd = runCatching { svc.open(every) }
                .onFailure { Log.w(TAG, "camera open failed", it) }
                .getOrNull()
            main.post {
                opening = false
                if (pfd == null) {
                    if (wanted) main.postDelayed({ if (wanted && reader == null) start() }, RETRY_MS)
                    return@post
                }
                if (!wanted || service !== svc) {
                    runCatching { pfd.close() }
                    // Unwanted by now: make sure the root side closes too.
                    ctl.post { runCatching { svc.close() } }
                    return@post
                }
                closeStream()
                stream = pfd
                openEvery = every
                Log.w(TAG, "camera open at " + (30 / every) + " fps")
                val t = Thread({ readLoop(pfd) }, "impulse-cam-read")
                reader = t
                t.start()
                // The rate changed while this open was in flight: reopen at the new one.
                if (wantEvery != every) main.post { if (wanted) start() }
            }
        }
    }

    private fun closeStream() {
        val pfd = stream
        stream = null
        reader = null
        runCatching { pfd?.close() } // unblocks the reader
    }

    private fun readLoop(pfd: ParcelFileDescriptor) {
        var announced = false
        var scratch = ByteArray(0)
        try {
            DataInputStream(BufferedInputStream(ParcelFileDescriptor.AutoCloseInputStream(pfd), 1 shl 16)).use { input ->
                while (reader === Thread.currentThread()) {
                    val magic = input.readInt()
                    val bpp = when (magic) {
                        CameraFeedService.MAGIC_RAW -> 3
                        CameraFeedService.MAGIC -> 4 // an older feed service still running
                        else -> throw IOException("bad frame header")
                    }
                    val w = input.readInt()
                    val h = input.readInt()
                    if (w <= 0 || h <= 0 || w > 4096 || h > 4096) throw IOException("bad frame size")
                    val size = w * h * bpp
                    var buf = pool.poll()
                    if (buf != null && buf.size != size) {
                        // The frame size changed: retire the old array so a new one can take its slot.
                        buf = null
                        poolAllocated--
                    }
                    if (buf == null && poolAllocated < POOL_SIZE) {
                        buf = ByteArray(size)
                        poolAllocated++
                    }
                    if (buf == null) {
                        // GL is behind: consume this frame and drop it.
                        if (scratch.size != size) scratch = ByteArray(size)
                        input.readFully(scratch)
                        continue
                    }
                    input.readFully(buf)
                    fanout.submitCameraFrame(buf, w, h, bpp) { pool.offer(it) }
                    if (!announced) {
                        announced = true
                        Log.w(TAG, "camera live ${w}x$h")
                        main.post { onState(StreamProtocol.STATE_LIVE) }
                    }
                }
            }
        } catch (e: IOException) {
            if (reader === Thread.currentThread()) Log.w(TAG, "camera stream ended: ${e.message}")
        }
        if (reader === Thread.currentThread()) {
            // qcarcam exited or the root side died: reopen while still wanted.
            main.post {
                reader = null
                stream = null
                onState(StreamProtocol.STATE_AVAILABLE)
                if (wanted) main.postDelayed({ if (wanted && reader == null) start() }, RETRY_MS)
            }
        }
    }

    private fun args() = Shizuku.UserServiceArgs(ComponentName(context.packageName, CameraFeedService::class.java.name))
        .daemon(false)
        .processNameSuffix("camera")
        .debuggable(false)
        // A new Impulse build replaces a feed service still running the old code.
        .version(BuildConfig.VERSION_CODE)

    private fun shizukuReady(): Boolean = try {
        Shizuku.pingBinder() && Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED
    } catch (t: Throwable) {
        false
    }

    companion object {
        // WARN: this head unit drops Log.i/Log.d (persist.log.tag=WARN).
        private const val TAG = "ImpulseCamera"
        /** Every 2nd frame: 15 fps from the source's 30. The default; see [start] for 30. */
        private const val DUMP_EVERY = 2
        private const val FULL_RATE = 1
        private const val POOL_SIZE = 3
        private const val STOP_GRACE_MS = 5000L
        private const val UNBIND_IDLE_MS = 60_000L
        private const val RETRY_MS = 3000L
    }
}
