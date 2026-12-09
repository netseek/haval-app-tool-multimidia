package br.com.redesurftank.havalshisuku.streams

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CameraVisionMathTest {
    private fun frame(value: (Int, Int) -> Int): ByteArray {
        val w = CameraToneCurves.SAMPLE_W
        val h = CameraToneCurves.SAMPLE_H
        return ByteArray(w * h) { i -> value(i % w, i / w).coerceIn(0, 255).toByte() }
    }

    private fun curve(c: FloatArray, tile: Int, x: Float): Float {
        val b = (x * CameraToneCurves.BINS).toInt().coerceIn(0, CameraToneCurves.BINS - 1)
        return c[tile * CameraToneCurves.BINS + b]
    }

    @Test fun daylightFrameKeepsIdentity() {
        val c = CameraToneCurves.build(frame { x, y -> (x * 7 + y * 13) % 256 })
        for (t in 0 until CameraToneCurves.TILES_X * CameraToneCurves.TILES_Y) for (b in 0 until CameraToneCurves.BINS) {
            val x = (b + 0.5f) / CameraToneCurves.BINS
            assertEquals(x, c[t * CameraToneCurves.BINS + b], 0.01f)
        }
    }

    @Test fun darkFrameIsLiftedButCappedAndMonotonic() {
        val c = CameraToneCurves.build(frame { x, y -> 8 + (x + y) % 20 })
        for (t in 0 until CameraToneCurves.TILES_X * CameraToneCurves.TILES_Y) {
            var prev = 0f
            for (b in 0 until CameraToneCurves.BINS) {
                val x = (b + 0.5f) / CameraToneCurves.BINS
                val y = c[t * CameraToneCurves.BINS + b]
                assertTrue(y >= prev)
                assertTrue(y <= x * CameraToneCurves.MAX_GAIN + 1e-4f)
                prev = y
            }
        }
        assertTrue(curve(c, 0, 0.06f) > 0.12f)
        // Black point: the darkest bin stays black, no grey haze.
        assertEquals(0f, c[0], 0f)
    }

    @Test fun nightHighlightsAreSqueezed() {
        // Dark street with a bright lamp: the top of the curve stays below 1 (bloom held back).
        val c = CameraToneCurves.build(frame { x, y -> if (x in 70..90 && y < 16) 250 else 10 })
        assertTrue(curve(c, 4, 0.99f) < 0.97f)
        assertTrue(CameraToneCurves.softKnee(0.5f, 1f) == 0.5f)
        assertTrue(CameraToneCurves.softKnee(1f, 1f) < 0.95f)
    }

    @Test fun smoothingMovesPartWay() {
        val state = FloatArray(3)
        CameraToneCurves.smooth(state, floatArrayOf(1f, 1f, 1f), 0.3f, first = true)
        assertEquals(1f, state[0], 0f)
        CameraToneCurves.smooth(state, floatArrayOf(0f, 0f, 0f), 0.3f, first = false)
        assertEquals(0.7f, state[1], 1e-5f)
    }

    /** One anchor per row of [dets]: (cls, score, cx, cy, w, h). Channel-first, 84 channels. */
    private fun output(n: Int, vararg dets: FloatArray): FloatArray {
        val out = FloatArray(84 * n)
        for ((i, d) in dets.withIndex()) {
            out[i] = d[2]; out[n + i] = d[3]; out[2 * n + i] = d[4]; out[3 * n + i] = d[5]
            out[(4 + d[0].toInt()) * n + i] = d[1]
        }
        return out
    }

    @Test fun decodeKeepsWantedClassesAboveThresholdsWithNms() {
        val out = output(6,
            floatArrayOf(0f, 0.35f, 100f, 160f, 40f, 80f),   // person 0.35: kept (>= 0.30)
            floatArrayOf(2f, 0.35f, 200f, 160f, 60f, 40f),   // car 0.35: dropped (< 0.40)
            floatArrayOf(2f, 0.90f, 250f, 150f, 60f, 40f),   // car 0.90: kept
            floatArrayOf(2f, 0.80f, 252f, 151f, 60f, 40f),   // same car, lower: NMS
            floatArrayOf(39f, 0.95f, 50f, 50f, 20f, 20f),    // bottle: not a shown class
            floatArrayOf(16f, 0.50f, 30f, 200f, 30f, 20f))   // dog: kept
        val dets = CameraDetections.decode(out, 84, 6, 0)
        assertEquals(listOf(2, 16, 0), dets.map { it.cls })
        assertEquals(220f, dets[0].x1, 1e-3f)
    }

    @Test fun decodeScalesNormalisedBoxes() {
        val out = output(1, floatArrayOf(0f, 0.9f, 0.5f, 0.5f, 0.1f, 0.2f))
        val d = CameraDetections.decode(out, 84, 1, 0).single()
        assertEquals(144f, d.x1, 1e-3f)
        assertEquals(128f, d.y1, 1e-3f)
    }

    @Test fun trackerNeedsTwoOfThreeAndHolds() {
        val t = CameraDetections.Tracker()
        val d = CameraDetections.Det(0, 0.5f, 10f, 10f, 50f, 90f)
        assertTrue(t.update(listOf(d), 0).isEmpty())          // seen once: not yet
        assertEquals(1, t.update(listOf(d), 100).size)        // twice: shown
        val held = t.update(emptyList(), 200)                 // missed: held, fading
        assertEquals(1, held.size)
        assertTrue(held[0].second < 1f)
        assertTrue(t.update(emptyList(), 600).isEmpty())      // gone after the hold
        // A one-run flicker never shows.
        assertTrue(t.update(listOf(CameraDetections.Det(2, 0.9f, 200f, 100f, 260f, 140f)), 700).isEmpty())
        assertTrue(t.update(emptyList(), 800).isEmpty())
    }

    @Test fun ellipseMaskWithoutProtos() {
        val t = CameraDetections.Tracker()
        val d = CameraDetections.Det(0, 0.9f, 80f, 80f, 160f, 240f)
        t.update(listOf(d), 0)
        val shown = t.update(listOf(d), 100)
        val mask = CameraDetections.paintMask(shown, null, 0, 0)
        val centre = ((40 * CameraDetections.MASK) + 30) * 4
        assertTrue((mask[centre + 3].toInt() and 0xff) > 200)
        assertEquals(255, mask[centre].toInt() and 0xff) // person: red tint
        assertEquals(0, mask[((5 * CameraDetections.MASK) + 5) * 4 + 3].toInt())
    }
}
