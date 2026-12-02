package br.com.redesurftank.havalshisuku.radar.review

import br.com.redesurftank.havalshisuku.radar.RadarCamera
import kotlin.math.floor

/** A personal snapshot, never a replacement for a vendor's cache. */
data class ReviewCamera(
    val key: String, val lat: Double, val lon: Double, val source: String,
    val limitKmh: Int?, val bearing: Float?, val bidirectional: Boolean = false,
    val kind: Int? = null, val directionBasis: String = "LEGACY",
    val sourceName: String? = null, val useDirection: Boolean = true
) {
    fun computedKey() = keyFor(source, lat, lon, limitKmh, kind, bearing, bidirectional, directionBasis)

    companion object {
        private fun keyFor(source: String, lat: Double, lon: Double, limitKmh: Int?, kind: Int?,
            bearing: Float?, bidirectional: Boolean, directionBasis: String): String {
            val angle = bearing?.let { floor((((it.toDouble() % 360.0) + 360.0) % 360.0) * 100 + 0.5).toLong() }
            return listOf(source, floor(lat * 10_000_000 + 0.5).toLong(),
                floor(lon * 10_000_000 + 0.5).toLong(), limitKmh ?: "-", kind ?: "-",
                angle ?: "-", if (bidirectional) 1 else 0, directionBasis).joinToString("|")
        }
        fun keyOf(camera: RadarCamera) = keyFor(camera.source.code, camera.lat, camera.lon,
            camera.limitKmh, camera.kind, camera.bearing, camera.bidirectional, camera.directionBasis.name)
        fun from(camera: RadarCamera) = ReviewCamera(keyOf(camera), camera.lat, camera.lon, camera.source.code,
            camera.limitKmh, camera.bearing, camera.bidirectional, camera.kind, camera.directionBasis.name,
            camera.sourceName, camera.useDirection)
    }
}

data class ReviewFix(val lat: Double, val lon: Double, val atMs: Long, val elapsedMs: Long,
    val ageMs: Long = 0, val accuracyM: Float? = null, val bearing: Float? = null, val speedMps: Float? = null)

data class ReviewAlert(val atMs: Long, val lat: Double, val lon: Double, val limitKmh: Int?,
    val origins: List<ReviewCamera>, val overLimit: Boolean? = null)

data class ReviewObservation(val id: String, val createdAtMs: Long, val triggerElapsedMs: Long,
    val position: ReviewFix?, val samples: List<ReviewFix>, val alerts: List<ReviewAlert>,
    val state: String = "collecting", val issue: String? = null)

data class ReviewCorrection(val id: String, val revision: Int, val updatedAtMs: Long,
    val operation: String, val targets: List<ReviewCamera>, val lat: Double? = null, val lon: Double? = null,
    val note: String = "", val observationId: String? = null, val newLimitKmh: Int? = null)

data class ReviewMergePreview(val token: String, val additions: Int, val unchanged: Int, val conflicts: List<String>)
