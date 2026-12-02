package br.com.redesurftank.havalshisuku.radar.review

import br.com.redesurftank.havalshisuku.radar.RadarCamera
import org.junit.Assert.*
import org.junit.Test
import java.util.UUID

class ReviewCaptureTest {
    private fun fix(ms: Long, accuracy: Float? = 6f) = ReviewFix(-15.78, -47.91,
        1_700_000_000_000L + ms, ms, 0, accuracy, 90f, 10f)
    private fun alert(ms: Long): ReviewAlert {
        val origin = ReviewCamera.from(RadarCamera(-15.7801, -47.91, 60, 90f,
            RadarCamera.Source.OSM, directionBasis = RadarCamera.DirectionBasis.OSM_ORIENTATION))
        return ReviewAlert(1_700_000_000_000L + ms, origin.lat, origin.lon, 60, listOf(origin))
    }

    @Test fun onlySamplesInsideFiveSecondsOnEitherSideSurvive() {
        val capture = ReviewCapture()
        for (ms in 4_000L..10_000L step 1_000L) capture.onSample(fix(ms), alert(ms), ms)
        val initial = requireNotNull(capture.mark(1_700_000_010_000L, 10_000L))
        assertEquals("incomplete", initial.state)
        assertEquals("collecting_context", initial.issue)
        assertEquals((5_000L..10_000L step 1_000L).toList(), initial.samples.map { it.elapsedMs })
        for (ms in 11_000L..16_000L step 1_000L) capture.onSample(fix(ms), alert(ms), ms)
        val complete = capture.finishDue(16_000L).single()
        assertEquals("complete", complete.state)
        assertNull(complete.issue)
        assertEquals((5_000L..15_000L step 1_000L).toList(), complete.samples.map { it.elapsedMs })
        assertEquals(11, complete.alerts.size)
        assertEquals(initial.id, complete.id)
        assertTrue(capture.finishDue(17_000L).isEmpty())
    }

    @Test fun laterFixDoesNotInventAPositionAtAnEarlierTrigger() {
        val capture = ReviewCapture()
        val initial = requireNotNull(capture.mark(20_000L, 10_000L))
        assertNull(initial.position)
        assertEquals("gps_unavailable", initial.issue)
        capture.onSample(fix(11_000L), null, 11_000L)
        val completed = capture.finishDue(15_000L).single()
        assertNull(completed.position)
        assertEquals("incomplete", completed.state)
        assertEquals(1, completed.samples.size)
    }

    @Test fun anAlertAtTheTriggerRemainsIdentifiableWhenVehicleGpsIsUnavailable() {
        val capture = ReviewCapture()
        val current = alert(10_000L)
        val value = requireNotNull(capture.mark(20_000L, 10_000L, current))
        assertNull(value.position)
        assertEquals(listOf(current), value.alerts)
        assertEquals("gps_unavailable", value.issue)
    }

    @Test fun ageUsesMeasurementTimeRatherThanCallbackReceipt() {
        val capture = ReviewCapture()
        capture.onSample(fix(6_999L).copy(ageMs = 3_001L), null, 10_000L)
        val stale = requireNotNull(capture.mark(20_000L, 10_000L))
        assertNull(stale.position)
        assertEquals("gps_stale", stale.issue)
        val boundary = ReviewCapture()
        boundary.onSample(fix(7_000L).copy(ageMs = 3_000L, accuracyM = null), null, 10_000L)
        val accepted = requireNotNull(boundary.mark(20_000L, 10_000L))
        assertEquals(3_000L, accepted.position!!.ageMs)
        assertNull(accepted.position.accuracyM)
    }

    @Test fun validGpsWithoutAnAlertStillCreatesAnObservation() {
        val capture = ReviewCapture()
        capture.onSample(fix(10_000L), null, 10_000L)
        val mark = requireNotNull(capture.mark(20_000L, 10_000L))
        assertNotNull(mark.position)
        assertTrue(mark.alerts.isEmpty())
        assertNotNull(UUID.fromString(mark.id))
    }

    @Test fun overlappingMarksHaveIndependentWindowsAndIds() {
        val capture = ReviewCapture()
        capture.onSample(fix(10_000L), alert(10_000L), 10_000L)
        val first = requireNotNull(capture.mark(20_000L, 10_000L))
        capture.onSample(fix(11_000L), null, 11_000L)
        val second = requireNotNull(capture.mark(21_000L, 11_000L))
        assertNotEquals(first.id, second.id)
        assertEquals(first.id, capture.finishDue(15_000L).single().id)
        assertTrue(capture.finishDue(15_999L).isEmpty())
        assertEquals(second.id, capture.finishDue(16_000L).single().id)
    }

    @Test fun interruptionPreservesInitialObservationButClearsRealWorldHistory() {
        val capture = ReviewCapture()
        capture.onSample(fix(10_000L), alert(10_000L), 10_000L)
        val initial = requireNotNull(capture.mark(20_000L, 10_000L))
        val interrupted = capture.interrupt("simulation_started").single()
        assertEquals(initial.id, interrupted.id)
        assertEquals("incomplete", interrupted.state)
        assertEquals("simulation_started", interrupted.issue)
        assertTrue(capture.finishDue(15_000L).isEmpty())
        assertNull(capture.mark(21_000L, 11_000L)!!.position)
    }

    @Test fun futureInvalidAndOldSamplesDoNotBecomeCurrentCoordinates() {
        val capture = ReviewCapture()
        capture.onSample(fix(11_000L), null, 10_000L)
        capture.onSample(fix(10_000L).copy(lat = Double.NaN), null, 10_000L)
        capture.onSample(fix(4_000L), null, 10_000L)
        val mark = requireNotNull(capture.mark(20_000L, 10_000L))
        assertNull(mark.position)
        assertTrue(mark.samples.isEmpty())
    }

    @Test fun pendingWorkIsBoundedAndFailedInitialWritesCanBeCancelled() {
        val capture = ReviewCapture()
        val marks = (1..64).map { requireNotNull(capture.mark(20_000L, 10_000L)) }
        assertNull(capture.mark(20_000L, 10_000L))
        capture.cancel(marks.first().id)
        assertNotNull(capture.mark(20_000L, 10_000L))
        assertEquals(64, capture.finishDue(15_000L).size)
    }

    @Test fun excessiveContextIsFlaggedInsteadOfSilentlyClaimingCompleteness() {
        val capture = ReviewCapture()
        for (ms in 9_900L..10_000L) capture.onSample(fix(ms), null, ms)
        val mark = requireNotNull(capture.mark(20_000L, 10_000L))
        assertEquals(64, mark.samples.size)
        assertEquals("context_limit", mark.issue)
        assertEquals("incomplete", capture.finishDue(15_000L).single().state)
    }

    @Test fun receiverStoppingAfterTheTriggerCannotClaimACompleteContext() {
        val capture = ReviewCapture()
        for (ms in 5_000L..10_000L step 1_000L) capture.onSample(fix(ms), null, ms)
        capture.mark(20_000L, 10_000L)
        val finished = capture.finishDue(15_000L).single()
        assertNotNull(finished.position)
        assertEquals("incomplete", finished.state)
        assertEquals("gps_context_incomplete", finished.issue)
    }

    @Test fun missingHistoryOrInteriorGpsGapIsExplicitlyIncomplete() {
        val withoutHistory = ReviewCapture()
        withoutHistory.onSample(fix(10_000L), null, 10_000L)
        withoutHistory.mark(20_000L, 10_000L)
        for (ms in 11_000L..15_000L step 1_000L) withoutHistory.onSample(fix(ms), null, ms)
        assertEquals("gps_context_incomplete", withoutHistory.finishDue(15_000L).single().issue)

        val withGap = ReviewCapture()
        for (ms in listOf(5_000L, 6_000L, 9_000L, 10_000L)) withGap.onSample(fix(ms), null, ms)
        withGap.mark(20_000L, 10_000L)
        for (ms in 11_000L..15_000L step 1_000L) withGap.onSample(fix(ms), null, ms)
        assertEquals("gps_context_incomplete", withGap.finishDue(15_000L).single().issue)
    }

    @Test fun oneHzEndpointToleranceAndTwoSecondGapAreAccepted() {
        val capture = ReviewCapture()
        for (ms in listOf(6_500L, 8_500L, 10_000L)) capture.onSample(fix(ms), null, ms)
        capture.mark(20_000L, 10_000L)
        for (ms in listOf(12_000L, 13_500L)) capture.onSample(fix(ms), null, ms)
        val finished = capture.finishDue(15_000L).single()
        assertEquals("complete", finished.state)
        assertNull(finished.issue)
    }
}
