package br.com.redesurftank.havalshisuku.radar

import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.io.Reader
import java.nio.charset.CodingErrorAction
import java.util.Locale

/** Canonical owner-imported CSV: X,Y,TYPE,SPEED,DirType,Direction. No Android/network APIs. */
object MapaRadarCsv {
    const val MAX_BYTES = 8 * 1024 * 1024
    const val MAX_ROWS = 100_000
    private const val MAX_LINE = 1024
    private val HEADER = listOf("X", "Y", "TYPE", "SPEED", "DIRTYPE", "DIRECTION")

    data class Result(
        val cameras: List<RadarCamera>,
        val fixedRows: Int,
        val redLightRows: Int,
        val ignoredRows: Int,
        val duplicateRows: Int
    ) {
        val supportedRows: Int get() = fixedRows + redLightRows
    }

    class InvalidFile(message: String) : IOException(message)

    /** Bounds the bytes before decoding, including files supplied by a document provider. */
    fun parse(input: InputStream, source: RadarCamera.Source = RadarCamera.Source.MAPARADAR,
        checkCancelled: () -> Unit = {}): Result {
        require(source.isImported) { "Escolha uma fonte importada." }
        val limited = object : FilterInputStream(input) {
            private var count = 0L
            private fun count(n: Int): Int {
                if (n > 0) count += n
                if (count > MAX_BYTES) throw InvalidFile("Arquivo maior que 8 MiB.")
                return n
            }
            override fun read(): Int { val n = super.read(); if (n >= 0) count(1); return n }
            override fun read(b: ByteArray, off: Int, len: Int): Int = count(`in`.read(b, off, len))
        }
        val decoder = Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
        return java.io.InputStreamReader(limited, decoder).buffered().use { parse(it, source, checkCancelled) }
    }

    internal fun parse(reader: Reader, source: RadarCamera.Source = RadarCamera.Source.MAPARADAR,
        checkCancelled: () -> Unit = {}): Result {
        require(source.isImported) { "Escolha uma fonte importada." }
        var lineNumber = 0
        fun line(): String? {
            val text = StringBuilder()
            while (true) {
                val c = reader.read()
                if (c < 0) return if (text.isEmpty()) null else text.toString()
                if (c == '\n'.code) return text.toString().removeSuffix("\r")
                if (text.length >= MAX_LINE) throw InvalidFile("Linha maior que $MAX_LINE caracteres.")
                text.append(c.toChar())
            }
        }
        val header = line()?.removePrefix("\uFEFF") ?: throw InvalidFile("Arquivo vazio.")
        if (fields(header).map { it.uppercase(Locale.ROOT) } != HEADER) {
            throw InvalidFile("Cabeçalho esperado: X,Y,TYPE,SPEED,DirType,Direction.")
        }
        val cameras = LinkedHashSet<RadarCamera>()
        var fixed = 0; var redLight = 0; var ignored = 0; var duplicates = 0
        while (true) {
            checkCancelled()
            val row = line() ?: break
            lineNumber++
            if (lineNumber > MAX_ROWS) throw InvalidFile("Arquivo com mais de $MAX_ROWS linhas.")
            if (row.isBlank()) continue
            fun invalid(field: String): Nothing = throw InvalidFile("Linha ${lineNumber + 1}: $field inválido.")
            val p = try { fields(row) } catch (_: InvalidFile) { invalid("CSV") }
            if (p.size != 6) invalid("número de colunas")
            val type = p[2].toIntOrNull() ?: invalid("tipo")
            if (type != 1 && type != 2) { ignored++; continue }
            val lon = p[0].toDoubleOrNull()?.takeIf { it.isFinite() && it in -180.0..180.0 } ?: invalid("longitude")
            val lat = p[1].toDoubleOrNull()?.takeIf { it.isFinite() && it in -90.0..90.0 } ?: invalid("latitude")
            val limit = when {
                p[3].isBlank() || p[3] == "0" -> null
                else -> p[3].toIntOrNull()?.takeIf { it in 10..150 } ?: invalid("limite")
            }
            val directionType = p[4].toIntOrNull()?.takeIf { it in 0..2 } ?: invalid("DirType")
            val heading = when {
                p[5].isBlank() && directionType == 0 -> null
                else -> p[5].toFloatOrNull()?.takeIf { it.isFinite() && it in 0f..360f } ?: invalid("Direction")
            }
            val camera = RadarCamera(lat, lon, limit,
                if (directionType == 0) null else if (heading == 360f) 0f else heading!!,
                source, bidirectional = directionType == 2, kind = type,
                directionBasis = if (source == RadarCamera.Source.OTHER) RadarCamera.DirectionBasis.LEGACY
                    else RadarCamera.DirectionBasis.TRAFFIC)
            if (type == 1) fixed++ else redLight++
            if (!cameras.add(camera)) duplicates++
        }
        if (cameras.isEmpty()) throw InvalidFile("Nenhum radar fixo ou semáforo com radar válido no arquivo.")
        return Result(cameras.toList(), fixed, redLight, ignored, duplicates)
    }

    /** Numeric CSV fields may be quoted; quoted newlines and extra columns are rejected. */
    private fun fields(line: String): List<String> = line.split(',').map { raw ->
        val value = raw.trim()
        if ('"' !in value) value else {
            if (value.length < 2 || value.first() != '"' || value.last() != '"' || '"' in value.substring(1, value.lastIndex)) {
                throw InvalidFile("CSV inválido.")
            }
            value.substring(1, value.lastIndex).trim()
        }
    }
}
