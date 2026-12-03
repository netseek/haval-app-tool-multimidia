package br.com.redesurftank.havalshisuku.radar

/** Imported passes: original anchors, established position/limit and visible conflicts. */
object MapaRadarMerge {
    const val RADIUS_M = RadarSources.MERGE_RADIUS_M
    const val MAX_ANGLE = 30f
    data class Result(val cameras: List<RadarCamera>, val matched: Int, val limitConflicts: Int)

    fun merge(base: List<RadarCamera>, imported: List<RadarCamera>): Result {
        if (imported.isEmpty()) return Result(base, 0, 0)
        val pairs = RadarMerge.pair(imported, base, RADIUS_M, MAX_ANGLE, originalPositions = true).associateBy { it.left }
        val used = BooleanArray(base.size)
        val result = ArrayList<RadarCamera>(base.size + imported.size)
        var conflicts = 0
        for (mi in imported.indices.sortedBy { RadarMerge.key(imported[it]) }) {
            val m = imported[mi]
            val pair = pairs[mi]
            if (pair == null) { result.add(m); continue }
            val b = base[pair.right]
            used[pair.right] = true
            if (m.limitKmh != null && b.limitKmh != null && m.limitKmh != b.limitKmh) conflicts++
            val other = m.source == RadarCamera.Source.OTHER
            // Other is complementary only. Unconfirmed raw angle/both flags cannot
            // become a road hint or expand the existing camera's directional coverage.
            val baseHasDirection = b.bearing != null || b.bidirectional
            val direction = if (other) {
                if (baseHasDirection) b
                else if (m.enforcedBearing != null || m.effectiveBidirectional) m else b
            } else when {
                // Preserve the established MapaRadar policy independently of Other.
                m.enforcedBearing != null && b.effectiveDirectionBasis != RadarCamera.DirectionBasis.TRAFFIC -> m
                b.enforcedBearing != null -> b
                m.bearing != null -> m
                else -> b
            }
            val representative = if (other) b else m
            val both = if (other) {
                if (baseHasDirection) b.bidirectional else m.effectiveBidirectional
            } else m.bidirectional || b.bidirectional
            result.add(representative.copy(lat = b.lat, lon = b.lon, limitKmh = b.limitKmh ?: m.limitKmh,
                bearing = direction.bearing, directionBasis = direction.effectiveDirectionBasis,
                kind = if (other) b.kind ?: m.kind else m.kind,
                useDirection = if (representative.source == RadarCamera.Source.OTHER) direction.useDirection else representative.useDirection,
                bidirectional = both, origins = RadarMerge.origins(m, b)))
        }
        base.indices.sortedBy { RadarMerge.key(base[it]) }.forEach { if (!used[it]) result.add(base[it]) }
        return Result(result, pairs.size, conflicts)
    }
}
