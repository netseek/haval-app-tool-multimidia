package br.com.redesurftank.havalshisuku.projectors

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.graphics.Shader
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import java.lang.ref.WeakReference

/**
 * The theme's insets (native masks) over the map's card-edge fade band.
 *
 * A cluster map SurfaceView cuts through the window, masks included, over its whole rect. While
 * the car's native card is up the map fades to transparent over its last [ClusterMapRenderer]
 * edge band, and there the car's own cluster showed through, including the battery/range gauge
 * the insets normally hide (owner, 2026-12-04). This view sits just above the SurfaceView and
 * redraws [source] (the masks) inside the band, ramping from 0 to full over its first
 * [RAMP_FRACTION], so the map dissolves into the insets. Rows with no mask stay transparent and
 * still dissolve into the car's card, as before. Drawn only on [setBand]; no per-frame work.
 */
internal class MapInsetFade(context: Context, source: View?) : View(context) {
    private val sourceRef = WeakReference(source)
    private val maskPaint = Paint().apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN) }
    private var band = Rect()

    init {
        visibility = GONE
        setWillNotDraw(false)
    }

    /** Shows the insets over [rect] (panel px), or hides with null. Main thread. */
    fun setBand(rect: Rect?) {
        if (rect == null || rect.isEmpty) {
            if (visibility != GONE) visibility = GONE
            return
        }
        if (rect != band) {
            band = Rect(rect)
            layoutParams = FrameLayout.LayoutParams(rect.width(), rect.height()).apply {
                leftMargin = rect.left
                topMargin = rect.top
                gravity = Gravity.TOP or Gravity.START
            }
            maskPaint.shader = LinearGradient(
                0f, 0f, rect.width() * RAMP_FRACTION, 0f,
                0x00000000, 0xFF000000.toInt(), Shader.TileMode.CLAMP
            )
        }
        if (visibility != VISIBLE) visibility = VISIBLE
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val src = sourceRef.get() ?: return
        if (!src.isShown || band.isEmpty) return
        val w = width.toFloat()
        val h = height.toFloat()
        val saved = canvas.saveLayer(0f, 0f, w, h, null)
        canvas.save()
        canvas.translate((src.left - band.left).toFloat(), (src.top - band.top).toFloat())
        src.draw(canvas)
        canvas.restore()
        canvas.drawRect(0f, 0f, w, h, maskPaint)
        canvas.restoreToCount(saved)
    }

    companion object {
        /** Insets reach full strength this far into the band: the car shows through at most ~8 %. */
        const val RAMP_FRACTION = 0.3f

        /** The fade band of a map window that ends at [edge], or null when there is no edge. */
        fun bandFor(window: Rect, edge: Int, width: Int): Rect? =
            if (edge < 0) null else Rect((edge - width).coerceAtLeast(window.left), window.top, edge, window.bottom)
    }
}
