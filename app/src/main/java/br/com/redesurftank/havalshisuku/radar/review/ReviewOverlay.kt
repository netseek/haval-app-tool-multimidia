package br.com.redesurftank.havalshisuku.radar.review

import br.com.redesurftank.havalshisuku.radar.RadarCamera

/** Preparation-only overlay. Never edits source caches or searches by proximity. */
internal object ReviewOverlay {
    data class Result(val cameras: List<RadarCamera>, val pendingIds: Set<String>,
        val originalsByEffectiveKey: Map<String, List<ReviewCamera>>)

    fun apply(raw: List<RadarCamera>, corrections: List<ReviewCorrection>): Result {
        val active = corrections.filter { it.operation != "revoke" }
        if (active.isEmpty()) return Result(raw, emptySet(), emptyMap())
        val keyed = raw.map { ReviewCamera.keyOf(it) to it }
        val available = keyed.groupingBy { it.first }.eachCount()
        val owners = active.flatMap { value -> value.targets.map { it.key }.distinct().map { it to value.id } }
            .groupBy({ it.first }, { it.second })
        val pending = linkedSetOf<String>()
        val accepted = linkedMapOf<String, ReviewCorrection>()
        for (value in active) {
            val targets = value.targets.map { it.key }
            // All-or-nothing: absent/disabled sources and duplicate raw identities need review.
            val valid = targets.isNotEmpty() && targets.distinct().size == targets.size &&
                targets.all { available[it] == 1 && owners[it]?.distinct()?.size == 1 } &&
                (value.newLimitKmh == null || value.newLimitKmh in 1..300) &&
                (value.operation in setOf("speed", "relocate") || value.newLimitKmh == null) &&
                (value.operation != "speed" || value.newLimitKmh != null) &&
                (value.operation == "disable" || value.operation == "speed" || value.operation == "relocate" &&
                    value.lat?.let { it.isFinite() && it in -90.0..90.0 } == true &&
                    value.lon?.let { it.isFinite() && it in -180.0..180.0 } == true)
            if (!valid) { pending += value.id; continue }
            targets.forEach { accepted[it] = value }
        }
        val originals = linkedMapOf<String, MutableList<ReviewCamera>>()
        val result = keyed.mapNotNull { (key, camera) ->
            val effective = when (val value = accepted[key]) {
                null -> camera
                else -> when (value.operation) {
                    "disable" -> null
                    // Operational origins must use the new location, otherwise original-anchor
                    // merge guards could restore the old location. Originals live in the overlay.
                    "relocate" -> camera.copy(lat = requireNotNull(value.lat), lon = requireNotNull(value.lon), limitKmh = value.newLimitKmh ?: camera.limitKmh, origins = emptyList())
                    "speed" -> camera.copy(limitKmh = requireNotNull(value.newLimitKmh), origins = emptyList())
                    else -> camera
                }
            }
            if (effective != null && accepted[key]?.operation in setOf("relocate", "speed"))
                originals.getOrPut(ReviewCamera.keyOf(effective)) { mutableListOf() }.add(ReviewCamera.from(camera))
            effective
        }
        // Unchanged cameras usually need no alias. Include only a real raw camera sharing a
        // corrected destination key, so convergence cannot hide its identity from future capture.
        keyed.forEach { (key, camera) ->
            if (key in originals && key !in accepted) originals.getValue(key).add(ReviewCamera.from(camera))
        }
        return Result(result, pending, originals.mapValues { (_, values) -> values.distinctBy { it.key } })
    }
}
