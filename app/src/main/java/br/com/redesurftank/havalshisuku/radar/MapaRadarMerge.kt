package br.com.redesurftank.havalshisuku.radar

/** Third source: original anchors, established position/limit and visible conflicts. */
object MapaRadarMerge {
    const val RADIUS_M = 30.0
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
            // Explicit travel direction is better specified than orientation/km inference.
            // An unrestricted import must not erase known directional coverage.
            val direction = when {
                m.enforcedBearing != null && b.effectiveDirectionBasis != RadarCamera.DirectionBasis.TRAFFIC -> m
                b.enforcedBearing != null -> b
                m.bearing != null -> m
                else -> b
            }
            result.add(m.copy(lat = b.lat, lon = b.lon, limitKmh = b.limitKmh ?: m.limitKmh,
                bearing = direction.bearing, directionBasis = direction.effectiveDirectionBasis,
                bidirectional = m.bidirectional || b.bidirectional, origins = RadarMerge.origins(m, b)))
        }
        base.indices.sortedBy { RadarMerge.key(base[it]) }.forEach { if (!used[it]) result.add(base[it]) }
        return Result(result, pairs.size, conflicts)
    }
}
