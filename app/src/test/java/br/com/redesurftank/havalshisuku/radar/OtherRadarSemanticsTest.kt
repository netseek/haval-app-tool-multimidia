package br.com.redesurftank.havalshisuku.radar

import org.junit.Assert.*
import org.junit.Test

/** Owner-supplied directions must be confirmed; raw CSV evidence remains unchanged. */
class OtherRadarSemanticsTest {
    private fun other(bearing: Float? = 180f, both: Boolean = false, confirmed: Boolean = false) =
        RadarCamera(0.0, 0.0, 80, bearing, RadarCamera.Source.OTHER, both, 1,
            RadarCamera.DirectionBasis.TRAFFIC, sourceName = "Minha base", useDirection = confirmed)

    @Test fun unconfirmedDirectionsRetainRawValuesWithoutVetoHintOrBidirectionalCoverage() {
        val raw = other(bearing = 90f, both = true)
        assertEquals(90f, raw.bearing!!, 0f); assertTrue(raw.bidirectional)
        assertEquals(RadarCamera.DirectionBasis.UNKNOWN, raw.effectiveDirectionBasis)
        assertNull(raw.enforcedBearing); assertNull(raw.roadHintBearing)
        assertFalse(raw.effectiveBidirectional)
        val observation = raw.observations.single()
        assertEquals("Minha base", observation.sourceName)
        assertFalse(observation.useDirection)
        assertEquals(raw, observation.camera())
        val confirmed = raw.copy(useDirection = true)
        assertEquals(RadarCamera.DirectionBasis.TRAFFIC, confirmed.effectiveDirectionBasis)
        assertEquals(90f, confirmed.enforcedBearing!!, 0f)
        assertEquals(90f, confirmed.roadHintBearing!!, 0f); assertTrue(confirmed.effectiveBidirectional)
    }

    @Test fun anUnconfirmedOtherAxisCannotExpandTheKnownMaparadarEnforcementDirection() {
        val base = RadarCamera(0.0, 0.0, 50, 0f, RadarCamera.Source.MAPARADAR,
            kind = 1, directionBasis = RadarCamera.DirectionBasis.TRAFFIC)
        val raw = other(bearing = 180f, both = true)
        val result = MapaRadarMerge.merge(listOf(base), listOf(raw))
        val merged = result.cameras.single()
        assertEquals(1, result.matched); assertEquals(1, result.limitConflicts)
        assertEquals(base.source, merged.source); assertEquals(50, merged.limitKmh)
        assertEquals(base.lat, merged.lat, 0.0); assertEquals(base.lon, merged.lon, 0.0)
        assertEquals(0f, merged.enforcedBearing!!, 0f)
        assertFalse(merged.effectiveBidirectional)
        val original = merged.observations.single { it.source == RadarCamera.Source.OTHER }
        assertEquals(180f, original.bearing!!, 0f); assertTrue(original.bidirectional)
        assertFalse(original.useDirection); assertEquals("Minha base", original.sourceName)
    }

    @Test fun unconfirmedRoadHintDoesNotPreferAFartherPerpendicularRoad() {
        val north = RoadSnippet(0, doubleArrayOf(-0.001, 0.001), doubleArrayOf(0.0, 0.0))
        val east = RoadSnippet(0, doubleArrayOf(5 / RadarGeo.METERS_PER_DEG, 5 / RadarGeo.METERS_PER_DEG),
            doubleArrayOf(-0.001, 0.001))
        val raw = other(bearing = 90f)
        assertSame(north, RadarRoads.tie(listOf(raw), listOf(north, east)).single()!!.snippet)
        assertSame(east, RadarRoads.tie(listOf(raw.copy(useDirection = true)), listOf(north, east)).single()!!.snippet)
    }

    @Test fun oppositeRawHeadingDoesNotSuppressAnAlertUntilItsMeaningIsConfirmed() {
        fun drive(camera: RadarCamera): RadarAlertEngine.Update {
            val engine = RadarAlertEngine(); val index = RadarIndex(listOf(camera))
            engine.onFix(RadarAlertEngine.Fix(-80 / RadarGeo.METERS_PER_DEG, 0.0, 0f, 15f, 1_000),
                54.0, RadarAlertEngine.Config(), index)
            return engine.onFix(RadarAlertEngine.Fix(-60 / RadarGeo.METERS_PER_DEG, 0.0, 0f, 15f, 2_000),
                54.0, RadarAlertEngine.Config(), index)
        }
        assertNotNull(drive(other()).alert)
        val confirmed = drive(other(confirmed = true))
        assertNull(confirmed.alert)
        assertNull(confirmed.event)
    }

    @Test fun maparadarKeepsItsDirectionPolicyWhileEveryMergeUsesThirtyMetres() {
        val map = other().copy(source = RadarCamera.Source.MAPARADAR, sourceName = null)
        assertEquals(180f, map.enforcedBearing!!, 0f)
        assertEquals(30.0, RadarSources.MERGE_RADIUS_M, 0.0)
        assertEquals(30.0, MapaRadarMerge.RADIUS_M, 0.0)
        val left = RadarCamera(0.0, 0.0, 60, null, RadarCamera.Source.OSM)
        val right = left.copy(lat = 55 / RadarGeo.METERS_PER_DEG, source = RadarCamera.Source.ANTT)
        assertEquals(2, RadarSources.merge(listOf(left), listOf(right)).size)
        val atThirtyFive = other(bearing = null).copy(lat = 35 / RadarGeo.METERS_PER_DEG)
        assertEquals(0, MapaRadarMerge.merge(listOf(left), listOf(atThirtyFive)).matched)
    }
}
