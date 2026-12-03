package br.com.redesurftank.havalshisuku.radar.review

import java.util.UUID

/** Radar-looper state only. No storage, Android calls, diagnostic preference or GPS subscription. */
class ReviewCapture(private val newId: () -> String = { UUID.randomUUID().toString() }) {
    companion object {
        const val WINDOW_MS = 5_000L
        const val MAX_FIX_AGE_MS = 3_000L
        private const val MAX_CONTEXT = 64
        private const val MAX_ALERTS = 32
        private const val MAX_PENDING = 64
    }

    private data class Sample(val fix: ReviewFix, val alert: ReviewAlert?)
    private data class Pending(var value: ReviewObservation, val endMs: Long)
    private val history = ArrayDeque<Sample>()
    private val pending = LinkedHashMap<String, Pending>()
    private var historyLimitedUntilMs = Long.MIN_VALUE

    /** Timestamp is the receiver's monotonic measurement time, not the callback's arrival time. */
    fun onSample(fix: ReviewFix, alert: ReviewAlert?, nowElapsedMs: Long) {
        if (!usableCoordinates(fix) || fix.elapsedMs > nowElapsedMs || fix.ageMs < 0) return
        trim(nowElapsedMs)
        if (fix.elapsedMs >= nowElapsedMs - WINDOW_MS) {
            history.addLast(Sample(fix, alert))
            if (history.size > MAX_CONTEXT) {
                val dropped = history.removeFirst()
                historyLimitedUntilMs = maxOf(historyLimitedUntilMs, dropped.fix.elapsedMs + WINDOW_MS)
            }
        }
        pending.values.forEach { item ->
            if (fix.elapsedMs in (item.value.triggerElapsedMs - WINDOW_MS)..item.endMs) {
                var issue = item.value.issue
                val samples = item.value.samples.toMutableList()
                if (samples.none { it.elapsedMs == fix.elapsedMs }) {
                    if (samples.size < MAX_CONTEXT) samples.add(fix) else issue = "context_limit"
                }
                val alerts = item.value.alerts.toMutableList()
                if (alert != null && alerts.none { it == alert }) {
                    if (alerts.size < MAX_ALERTS) alerts.add(alert) else issue = "context_limit"
                }
                item.value = item.value.copy(samples = samples.sortedBy { it.elapsedMs }, alerts = alerts, issue = issue)
            }
        }
    }

    /** Initial snapshot is deliberately incomplete until the post-trigger window has finished. */
    fun mark(createdAtMs: Long, triggerElapsedMs: Long, currentAlert: ReviewAlert? = null): ReviewObservation? {
        if (pending.size >= MAX_PENDING) return null
        trim(triggerElapsedMs)
        val samples = history.filter { it.fix.elapsedMs in (triggerElapsedMs - WINDOW_MS)..triggerElapsedMs }
        val latest = samples.maxByOrNull { it.fix.elapsedMs }?.fix
        val position = latest?.takeIf { triggerElapsedMs - it.elapsedMs in 0..MAX_FIX_AGE_MS }
            ?.let { it.copy(ageMs = triggerElapsedMs - it.elapsedMs) }
        val issue = when {
            triggerElapsedMs <= historyLimitedUntilMs -> "context_limit"
            latest == null -> "gps_unavailable"
            position == null -> "gps_stale"
            else -> "collecting_context"
        }
        val alerts = (samples.mapNotNull { it.alert } + listOfNotNull(currentAlert)).distinct()
        val value = ReviewObservation(newId(), createdAtMs, triggerElapsedMs, position,
            samples.map { it.fix }, alerts.take(MAX_ALERTS), "incomplete",
            if (alerts.size > MAX_ALERTS) "context_limit" else issue)
        pending[value.id] = Pending(value, triggerElapsedMs + WINDOW_MS)
        return value
    }

    fun finishDue(nowElapsedMs: Long): List<ReviewObservation> {
        val ready = pending.values.filter { nowElapsedMs >= it.endMs }.map { item ->
            val value = item.value
            if (value.position != null && value.issue == "collecting_context") {
                if (coversWindow(value)) value.copy(state = "complete", issue = null)
                else value.copy(state = "incomplete", issue = "gps_context_incomplete")
            } else value.copy(state = "incomplete")
        }
        ready.forEach { pending.remove(it.id) }
        return ready
    }

    /** Tracking OFF/demo/restart cannot complete a real-world observation with synthetic samples. */
    fun interrupt(reason: String): List<ReviewObservation> {
        val values = pending.values.map { it.value.copy(state = "incomplete", issue = reason) }
        pending.clear()
        history.clear()
        historyLimitedUntilMs = Long.MIN_VALUE
        return values
    }

    fun cancel(id: String) { pending.remove(id) }

    /** A timeout alone does not prove that the receiver delivered the surrounding trace. */
    private fun coversWindow(value: ReviewObservation): Boolean {
        val times = value.samples.filter { it.ageMs in 0..MAX_FIX_AGE_MS }
            .map { it.elapsedMs }.distinct().sorted()
        if (times.isEmpty()) return false
        return times.first() <= value.triggerElapsedMs - WINDOW_MS + 1_500L &&
            times.last() >= value.triggerElapsedMs + WINDOW_MS - 1_500L &&
            times.zipWithNext().all { (left, right) -> right - left <= 2_000L }
    }

    private fun trim(nowElapsedMs: Long) {
        val kept = history.filter { it.fix.elapsedMs in (nowElapsedMs - WINDOW_MS)..nowElapsedMs }
        history.clear()
        history.addAll(kept)
        if (nowElapsedMs > historyLimitedUntilMs) historyLimitedUntilMs = Long.MIN_VALUE
    }

    private fun usableCoordinates(fix: ReviewFix) = fix.lat.isFinite() && fix.lon.isFinite() &&
        fix.lat in -90.0..90.0 && fix.lon in -180.0..180.0
}
