package br.com.redesurftank.havalshisuku.streams

import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min

/**
 * The rear camera detector's maths (pure Kotlin, unit-tested on the PC): YOLOv8(-seg) output
 * decode, NMS, a small IoU tracker that keeps one-frame flickers off the screen, and the mask.
 *
 * Coordinates: the model sees the rear camera crop letterboxed into [INPUT] x [INPUT] (the crop is
 * wider than tall, so it fills the width with grey bars above and below). Boxes are kept in that
 * input space (pixels); [GlFanout] maps them back with [LETTERBOX_TOP].
 */
object CameraDetections {
    const val INPUT = 320
    /** Rear crop 1054 x 720 into 320 wide: 218.6 px tall, centred. */
    const val CROP_W = 1054f
    const val CROP_H = 720f
    val CONTENT_H = INPUT * CROP_H / CROP_W
    val LETTERBOX_TOP = (INPUT - CONTENT_H) / 2f

    /** COCO ids shown, and the label each gets (Portuguese, as the rest of the UI). */
    val LABELS: Map<Int, String> = mapOf(
        0 to "pessoa", 1 to "bicicleta", 2 to "carro", 3 to "moto", 5 to "ônibus", 7 to "caminhão",
        14 to "pássaro", 15 to "gato", 16 to "cachorro", 17 to "cavalo", 18 to "ovelha", 19 to "vaca",
    )
    private val VULNERABLE = setOf(0, 1, 3, 14, 15, 16, 17, 18, 19)

    fun isVulnerable(cls: Int) = cls in VULNERABLE

    /** Per-class score to be considered at all (probe 2026-12-08: a person at ~10 m scored 0.30-0.39). */
    fun threshold(cls: Int) = if (isVulnerable(cls)) 0.30f else 0.40f

    class Det(val cls: Int, val score: Float, val x1: Float, val y1: Float, val x2: Float, val y2: Float,
              val coef: FloatArray? = null) {
        val area get() = max(0f, x2 - x1) * max(0f, y2 - y1)
    }

    fun iou(a: Det, b: Det): Float {
        val w = min(a.x2, b.x2) - max(a.x1, b.x1)
        val h = min(a.y2, b.y2) - max(a.y1, b.y1)
        if (w <= 0f || h <= 0f) return 0f
        val i = w * h
        return i / (a.area + b.area - i)
    }

    /**
     * Decodes output 0 of a YOLOv8 export, [1, 4 + 80 (+ nm), n] channel-first: cx, cy, w, h in
     * input pixels (or 0..1, scaled here), then class scores, then the mask coefficients. Keeps
     * the classes of [LABELS] above their [threshold], then per-class NMS.
     */
    fun decode(out: FloatArray, channels: Int, n: Int, maskCoefs: Int, iouLimit: Float = 0.45f): List<Det> {
        val classes = channels - 4 - maskCoefs
        require(classes >= 80 && out.size >= channels * n)
        // Normalised boxes (some exports) are all <= ~1: look at the widths.
        var maxWh = 0f
        for (i in 0 until n) maxWh = max(maxWh, out[2 * n + i])
        val scale = if (maxWh <= 1.5f) INPUT.toFloat() else 1f
        val found = ArrayList<Det>()
        for (i in 0 until n) {
            var best = -1
            var bestScore = 0f
            for (c in LABELS.keys) {
                val s = out[(4 + c) * n + i]
                if (s > bestScore) { bestScore = s; best = c }
            }
            if (best < 0 || bestScore < threshold(best)) continue
            val cx = out[i] * scale
            val cy = out[n + i] * scale
            val w = out[2 * n + i] * scale
            val h = out[3 * n + i] * scale
            val coef = if (maskCoefs > 0) FloatArray(maskCoefs) { k -> out[(4 + classes + k) * n + i] } else null
            found.add(Det(best, bestScore, cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, coef))
        }
        found.sortByDescending { it.score }
        val kept = ArrayList<Det>()
        for (d in found) {
            if (kept.none { it.cls == d.cls && iou(it, d) > iouLimit }) kept.add(d)
            if (kept.size >= MAX_DETS) break
        }
        return kept
    }

    const val MAX_DETS = 8

    /**
     * A detection on screen: confirmed once seen in 2 of the last 3 runs, held [HOLD_MS] after its
     * last sighting (fading), so a run that misses it does not make it blink.
     */
    class Track(var det: Det, val id: Int, var lastSeenMs: Long) {
        var hits = 1
        /** Bit history of the last runs, newest in bit 0. */
        var history = 1
        val confirmed get() = Integer.bitCount(history and 0b111) >= 2 || hits >= 3
    }

    const val HOLD_MS = 350L

    class Tracker {
        private val tracks = ArrayList<Track>()
        private var nextId = 1

        fun clear() = tracks.clear()

        /** One detector run at [nowMs]; returns the tracks to draw with their alpha (0..1). */
        fun update(dets: List<Det>, nowMs: Long): List<Pair<Track, Float>> {
            val used = BooleanArray(dets.size)
            for (t in tracks) {
                var best = -1
                var bestIou = 0.3f
                for ((k, d) in dets.withIndex()) {
                    if (used[k] || d.cls != t.det.cls && !(sameKind(d.cls, t.det.cls))) continue
                    val v = iou(t.det, d)
                    if (v > bestIou) { bestIou = v; best = k }
                }
                t.history = t.history shl 1
                if (best >= 0) {
                    used[best] = true
                    t.det = dets[best]
                    t.lastSeenMs = nowMs
                    t.hits++
                    t.history = t.history or 1
                }
            }
            tracks.removeAll { nowMs - it.lastSeenMs > HOLD_MS }
            for ((k, d) in dets.withIndex()) if (!used[k]) tracks.add(Track(d, nextId++, nowMs))
            return tracks.filter { it.confirmed }.map { t ->
                val age = nowMs - t.lastSeenMs
                t to if (age <= 0) 1f else (1f - age.toFloat() / HOLD_MS).coerceIn(0f, 1f)
            }
        }

        /** Car/truck/bus swap labels on the same object from run to run. */
        private fun sameKind(a: Int, b: Int) = a in VEHICLES && b in VEHICLES
        private val VEHICLES = setOf(2, 5, 7)
    }

    /**
     * Paints the tracks into an [MASK] x [MASK] RGBA mask (premultiplied-free: rgb = tint, a =
     * strength), in input space. With protos ([protoW] x [protoW] x nm, NHWC, input/4 resolution),
     * the instance mask sigmoid(coef . proto) inside the box; without, a soft ellipse in the box.
     */
    fun paintMask(tracks: List<Pair<Track, Float>>, protos: FloatArray?, protoW: Int, nm: Int,
                  out: ByteArray = ByteArray(MASK * MASK * 4)): ByteArray {
        out.fill(0)
        val k = INPUT.toFloat() / MASK
        for ((t, alpha) in tracks) {
            val d = t.det
            val tint = if (isVulnerable(d.cls)) TINT_VULNERABLE else TINT_VEHICLE
            val x0 = max(0, (d.x1 / k).toInt())
            val x1 = min(MASK - 1, (d.x2 / k).toInt())
            val y0 = max(0, (d.y1 / k).toInt())
            val y1 = min(MASK - 1, (d.y2 / k).toInt())
            val coef = d.coef
            for (y in y0..y1) for (x in x0..x1) {
                val m = if (protos != null && coef != null && protoW > 0) {
                    val px = min(protoW - 1, (x * protoW) / MASK)
                    val py = min(protoW - 1, (y * protoW) / MASK)
                    val base = (py * protoW + px) * nm
                    var acc = 0f
                    for (c in 0 until nm) acc += coef[c] * protos[base + c]
                    // Soft edge (0.3..0.7) rather than the hard 0.5 cut: the GPU's bilinear
                    // upscale of the 80 x 80 mask then gives a smooth contour, not 13 px steps.
                    val s = 1f / (1f + exp(-acc))
                    ((s - 0.3f) / 0.4f).coerceIn(0f, 1f).let { it * it * (3f - 2f * it) }
                } else {
                    val cx = (x0 + x1) / 2f
                    val cy = (y0 + y1) / 2f
                    val rx = max(1f, (x1 - x0) / 2f)
                    val ry = max(1f, (y1 - y0) / 2f)
                    val r = ((x - cx) / rx).let { it * it } + ((y - cy) / ry).let { it * it }
                    (1f - r).coerceIn(0f, 1f).let { min(1f, it * 2f) }
                }
                val a = (m * alpha * 255f).toInt()
                val o = (y * MASK + x) * 4
                if (a > (out[o + 3].toInt() and 0xff)) {
                    out[o] = tint[0]; out[o + 1] = tint[1]; out[o + 2] = tint[2]; out[o + 3] = a.toByte()
                }
            }
        }
        return out
    }

    /** Mask resolution: the seg model's prototypes are input/4 = 80. */
    const val MASK = 80
    private val TINT_VULNERABLE = byteArrayOf(255.toByte(), 70, 60)
    private val TINT_VEHICLE = byteArrayOf(40, 200.toByte(), 255.toByte())
    fun tintArgb(cls: Int): Int = if (isVulnerable(cls)) 0xFFFF463C.toInt() else 0xFF28C8FF.toInt()
}
