package br.com.redesurftank.havalshisuku.radar

/** Optional alert threshold inspired by CONTRAN Resolution 798/2020, Annex III. */
internal object RadarSpeedPolicy {
    fun isOverLimit(speedKmh: Double?, limitKmh: Int?, contranMargin: Boolean): Boolean {
        if (speedKmh == null || limitKmh == null) return false
        if (!contranMargin) return speedKmh > limitKmh
        if (!speedKmh.isFinite() || speedKmh < 0.0 || speedKmh > Int.MAX_VALUE) return false

        // The reference table uses whole km/h. This input is the car's reading.
        val wholeKmh = speedKmh.toInt()
        val consideredKmh = if (wholeKmh <= 100) {
            (wholeKmh - 7).coerceAtLeast(0)
        } else {
            // 93% of the input, rounded to the nearest whole km/h (half up).
            ((wholeKmh.toLong() * 93 + 50) / 100).toInt()
        }
        return consideredKmh > limitKmh
    }
}
