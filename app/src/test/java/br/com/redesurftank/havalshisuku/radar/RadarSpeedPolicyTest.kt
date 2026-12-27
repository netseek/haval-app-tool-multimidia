package br.com.redesurftank.havalshisuku.radar

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RadarSpeedPolicyTest {
    @Test fun `default comparison preserves fractions and strict inequality`() {
        assertFalse(RadarSpeedPolicy.isOverLimit(60.0, 60, contranMargin = false))
        assertTrue(RadarSpeedPolicy.isOverLimit(60.1, 60, contranMargin = false))
    }

    @Test fun `margin uses whole speeds and keeps equality below the excess threshold`() {
        assertFalse(RadarSpeedPolicy.isOverLimit(67.9, 60, contranMargin = true))
        assertTrue(RadarSpeedPolicy.isOverLimit(68.0, 60, contranMargin = true))
        assertFalse(RadarSpeedPolicy.isOverLimit(100.0, 93, contranMargin = true))
        assertTrue(RadarSpeedPolicy.isOverLimit(101.0, 93, contranMargin = true))
    }

    @Test fun `percentage branch rounds considered speed as in the reference table`() {
        assertFalse(RadarSpeedPolicy.isOverLimit(107.0, 100, contranMargin = true))
        assertFalse(RadarSpeedPolicy.isOverLimit(108.0, 100, contranMargin = true))
        assertTrue(RadarSpeedPolicy.isOverLimit(109.0, 100, contranMargin = true))
        assertFalse(RadarSpeedPolicy.isOverLimit(150.0, 140, contranMargin = true))
        assertTrue(RadarSpeedPolicy.isOverLimit(150.0, 139, contranMargin = true))
    }

    @Test fun `unavailable readings cannot classify an excess`() {
        for (margin in listOf(false, true)) {
            assertFalse(RadarSpeedPolicy.isOverLimit(null, 60, margin))
            assertFalse(RadarSpeedPolicy.isOverLimit(90.0, null, margin))
        }
        assertFalse(RadarSpeedPolicy.isOverLimit(Double.NaN, 60, contranMargin = true))
        assertFalse(RadarSpeedPolicy.isOverLimit(Double.POSITIVE_INFINITY, 60, contranMargin = true))
        assertFalse(RadarSpeedPolicy.isOverLimit(-1.0, 60, contranMargin = true))
    }
}
