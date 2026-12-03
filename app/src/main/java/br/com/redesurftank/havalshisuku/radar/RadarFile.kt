package br.com.redesurftank.havalshisuku.radar

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.util.Locale
import java.util.Base64
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

/**
 * The compact gzipped CSV Impulse keeps per source (the APK seed in assets/radar and the daily
 * download in files/radar use the same format):
 *
 * ```
 * # impulse-radar v1 source=osm updated=2026-10-18T01:38:51Z
 * -22.929078,-43.092103,60,210
 * ```
 * Columns: lat, lon, limit km/h (empty = unknown), enforced travel bearing (empty = unknown or
 * both ways). Lines starting with `#` are comments; the first carries the metadata.
 * Legacy OSM/ANTT have four columns; imported MapaRadar/Other have six (both flag, category).
 * An optional seventh column preserves the direction basis. New explicit-both/source
 * metadata uses this extension; all historical four/six-column caches remain readable.
 */
object RadarFile {
    const val VERSION = "v1"

    data class Contents(val source: RadarCamera.Source, val updated: String, val cameras: List<RadarCamera>,
        val otherMetadata: OtherRadarMetadata? = null)

    fun encode(contents: Contents): ByteArray {
        val sb = StringBuilder(contents.cameras.size * 32)
        sb.append("# impulse-radar ").append(VERSION)
            .append(" source=").append(contents.source.code)
            .append(" updated=").append(contents.updated)
        if (contents.source == RadarCamera.Source.OTHER) contents.otherMetadata?.let { supplied ->
            val metadata = OtherRadarMetadata.create(supplied.name, supplied.useDirection)
            sb.append(" name64=").append(Base64.getUrlEncoder().withoutPadding().encodeToString(metadata.name.toByteArray(Charsets.UTF_8)))
                .append(" useDirection=").append(if (metadata.useDirection) "1" else "0")
        }
        sb.append('\n')
        for (c in contents.cameras) {
            if (contents.source.isImported) sb.append(c.lat).append(',').append(c.lon).append(',')
            else sb.append(String.format(Locale.US, "%.6f,%.6f,", c.lat, c.lon))
            c.limitKmh?.let { sb.append(it) }
            sb.append(',')
            if (contents.source.isImported) c.bearing?.let { sb.append(it) }
            else RadarGeo.roundBearing(c.bearing)?.let { sb.append(it) }
            if (contents.source.isImported) {
                sb.append(if (c.bidirectional) ",1," else ",0,").append(c.kind ?: 1)
                // UNKNOWN policy belongs to the header/runtime, not a new legacy-incompatible
                // row token. Preserve every raw numeric field for reopening/rollback.
                val basis = if (contents.source == RadarCamera.Source.OTHER &&
                    c.directionBasis !in listOf(RadarCamera.DirectionBasis.LEGACY, RadarCamera.DirectionBasis.TRAFFIC))
                    RadarCamera.DirectionBasis.LEGACY else c.directionBasis
                if (basis != RadarCamera.DirectionBasis.LEGACY) sb.append(',').append(basis.name)
            } else if (c.directionBasis != RadarCamera.DirectionBasis.LEGACY || c.bidirectional || c.kind != null) {
                sb.append(if (c.bidirectional) ",1," else ",0,")
                c.kind?.let { sb.append(it) }
                sb.append(',').append(c.directionBasis.name)
            }
            sb.append('\n')
        }
        val out = ByteArrayOutputStream()
        GZIPOutputStream(out).use { it.write(sb.toString().toByteArray(Charsets.UTF_8)) }
        return out.toByteArray()
    }

    /**
     * Null when the data isn't ours or can't be read; bad rows are skipped. Gzipped or plain:
     * the build tools unzip `.gz` assets on their own, so both forms can turn up.
     */
    fun decode(input: InputStream): Contents? = runCatching {
        val buffered = java.io.BufferedInputStream(input)
        buffered.mark(2)
        val gzip = buffered.read() == 0x1f && buffered.read() == 0x8b
        buffered.reset()
        val stream = if (gzip) GZIPInputStream(buffered) else buffered
        decodeText(stream.bufferedReader(Charsets.UTF_8).use { it.readText() })
    }.getOrNull()

    fun decodeText(text: String): Contents? {
        val lines = text.lineSequence().iterator()
        if (!lines.hasNext()) return null
        val header = lines.next()
        if (!header.startsWith("# impulse-radar $VERSION")) return null
        val meta = header.split(' ').mapNotNull { part ->
            val eq = part.indexOf('=')
            if (eq > 0) part.substring(0, eq) to part.substring(eq + 1) else null
        }.toMap()
        val source = RadarCamera.Source.fromCode(meta["source"].orEmpty()) ?: return null
        val cameras = ArrayList<RadarCamera>()
        for (line in lines) {
            if (line.isBlank() || line.startsWith("#")) continue
            val p = line.split(',')
            if (source.isImported && p.size !in 6..7) return null
            if (p.size < 4) continue
            val lat = p[0].toDoubleOrNull()
            val lon = p[1].toDoubleOrNull()
            if (lat == null || lon == null || lat !in -90.0..90.0 || lon !in -180.0..180.0) {
                if (source.isImported) return null
                continue
            }
            val basis = if (p.size == 7) runCatching { RadarCamera.DirectionBasis.valueOf(p[6]) }.getOrNull()
                ?: return null else RadarCamera.DirectionBasis.LEGACY
            if (source.isImported) {
                val limit = p[2].takeIf { it.isNotEmpty() }?.toIntOrNull()
                val bearing = p[3].takeIf { it.isNotEmpty() }?.toFloatOrNull()
                val kind = p[5].toIntOrNull()
                if ((p[2].isNotEmpty() && (limit == null || limit !in 10..150)) ||
                    (p[3].isNotEmpty() && (bearing == null || !bearing.isFinite() || bearing < 0f || bearing >= 360f)) ||
                    p[4] !in listOf("0", "1") || kind !in listOf(1, 2) || (p[4] == "1" && bearing == null) ||
                    basis !in listOf(RadarCamera.DirectionBasis.LEGACY, RadarCamera.DirectionBasis.TRAFFIC)) return null
                cameras.add(RadarCamera(lat, lon, limit, bearing, source, p[4] == "1", kind, basis))
            } else {
                if (p.size == 7 && (p[4] !in listOf("0", "1") || (p[5].isNotEmpty() && p[5].toIntOrNull() !in listOf(1,2)))) return null
                cameras.add(RadarCamera(lat, lon, p[2].toIntOrNull(), p[3].toFloatOrNull()?.takeIf { it.isFinite() }, source,
                    bidirectional = p.size == 7 && p[4] == "1", kind = if (p.size == 7) p[5].toIntOrNull() else null,
                    directionBasis = basis))
            }
        }
        val metadata = if (source == RadarCamera.Source.OTHER && ("name64" in meta || "useDirection" in meta)) {
            val name = runCatching {
                val encoded = meta["name64"] ?: throw IllegalArgumentException()
                require(encoded.length <= OtherRadarMetadata.MAX_NAME_LENGTH * 8)
                val bytes = Base64.getUrlDecoder().decode(encoded)
                Charsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
                    .decode(java.nio.ByteBuffer.wrap(bytes)).toString()
                    .also { require(OtherRadarMetadata.isValidName(it)) }
            }.getOrNull()
            // A damaged optional label must not discard coordinates or enable directions.
            OtherRadarMetadata.create(name ?: OtherRadarMetadata.DEFAULT_NAME,
                name != null && meta["useDirection"] == "1")
        } else null
        return Contents(source, meta["updated"].orEmpty(), cameras, metadata)
    }
}
