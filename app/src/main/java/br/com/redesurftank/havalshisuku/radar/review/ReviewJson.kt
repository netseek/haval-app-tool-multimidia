package br.com.redesurftank.havalshisuku.radar.review

import br.com.redesurftank.havalshisuku.radar.RadarCamera
import com.google.gson.Strictness
import com.google.gson.stream.JsonReader
import com.google.gson.stream.JsonToken
import org.json.JSONArray
import org.json.JSONObject
import java.io.StringReader
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.util.UUID

/** Public file format. Parsing has no filesystem, network or preference side effects. */
object ReviewJson {
    const val MAX_BYTES = 64 * 1024 * 1024
    const val MAX_CAMERAS = 100_000
    const val MAX_OBSERVATIONS = 10_000
    const val MAX_CORRECTIONS = 10_000
    private val REVIEW_SOURCES = setOf("o", "a", "m", "s")
    private fun uuid(value: String) = require(runCatching { UUID.fromString(value).toString() == value }.getOrDefault(false)) { "Identificador inválido." }
    private fun coordinate(lat: Double, lon: Double) = require(lat.isFinite() && lon.isFinite() && lat in -90.0..90.0 && lon in -180.0..180.0) { "Coordenadas inválidas." }
    private fun JSONObject.nullable(name: String, value: Any?): JSONObject = put(name, value ?: JSONObject.NULL)
    private fun array(values: List<JSONObject>) = JSONArray().also { a -> values.forEach { a.put(it) } }
    private fun JSONObject.number(name: String): Double {
        val n = get(name)
        require(n is Number && n.toDouble().isFinite()) { "Número inválido: $name." }
        return n.toDouble()
    }
    private fun JSONObject.long(name: String): Long {
        val n = number(name)
        require(n >= 0 && n <= 9_007_199_254_740_991.0 && n % 1.0 == 0.0) { "Inteiro inválido: $name." }
        return n.toLong()
    }
    private fun JSONObject.int(name: String): Int {
        val n = long(name)
        require(n <= Int.MAX_VALUE) { "Inteiro excessivo: $name." }
        return n.toInt()
    }
    private fun JSONObject.optionalNumber(name: String): Double? = if (!has(name) || isNull(name)) null else number(name)
    private fun JSONObject.optionalInt(name: String): Int? = if (!has(name) || isNull(name)) null else int(name)
    private fun JSONObject.optionalFloat(name: String): Float? = optionalNumber(name)?.toFloat()?.also { require(it.isFinite()) }
    private fun JSONObject.text(name: String, max: Int): String {
        val v = get(name)
        require(v is String && v.length <= max) { "Texto inválido: $name." }
        return v
    }
    private fun JSONObject.optionalText(name: String, max: Int): String? = if (!has(name) || isNull(name)) null else text(name, max)
    private fun JSONObject.bool(name: String, default: Boolean): Boolean {
        if (!has(name)) return default
        val value = get(name)
        require(value is Boolean) { "Opção inválida: $name." }
        return value
    }
    private fun <T> JSONArray.values(max: Int, parse: (JSONObject) -> T): List<T> {
        require(length() <= max) { "Arquivo excede o limite de registros." }
        return (0 until length()).map { parse(getJSONObject(it)) }
    }
    private fun parse(bytes: ByteArray): JSONObject {
        require(bytes.size <= MAX_BYTES) { "Arquivo maior que 64 MiB." }
        try {
            val text = Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString()
            // Reject hostile nesting before the recursive platform JSON parser sees it.
            var depth = 0
            var quoted = false
            var escaped = false
            for (char in text) {
                if (quoted) {
                    if (escaped) escaped = false
                    else if (char == '\\') escaped = true
                    else if (char == '"') quoted = false
                } else when (char) {
                    '"' -> quoted = true
                    '{', '[' -> { depth++; require(depth <= 32) { "JSON excessivamente aninhado." } }
                    '}', ']' -> { depth--; require(depth >= 0) }
                }
            }
            require(!quoted && depth == 0)
            // Gson is already an app dependency. Its strict streaming pass prevents the
            // lenient Android JSONObject parser from disagreeing with the depth scanner.
            JsonReader(StringReader(text)).use { reader ->
                reader.setStrictness(Strictness.STRICT)
                require(reader.peek() == JsonToken.BEGIN_OBJECT) { "JSON deve conter um objeto." }
                reader.skipValue()
                require(reader.peek() == JsonToken.END_DOCUMENT) { "Conteúdo extra após JSON." }
            }
            return JSONObject(text)
        } catch (error: Exception) { throw IllegalArgumentException("Arquivo JSON inválido.", error) }
    }
    private fun bytes(value: JSONObject) = value.toString().toByteArray(Charsets.UTF_8).also {
        require(it.size <= MAX_BYTES) { "Pacote maior que 64 MiB; selecione menos observações." }
    }
    private fun envelope(schema: String, atMs: Long, corrections: List<ReviewCorrection> = emptyList()): JSONObject {
        require(atMs in 0..9_007_199_254_740_991L) { "Data de exportação inválida." }
        return JSONObject().put("schema", schema).put("version", if (corrections.any { it.operation == "speed" || it.newLimitKmh != null }) 2 else 1).put("exportedAtMs", atMs)
    }

    fun cameraJson(value: ReviewCamera): JSONObject {
        coordinate(value.lat, value.lon)
        require(value.bearing == null || value.bearing.isFinite())
        require(value.limitKmh == null || value.limitKmh in 0..300)
        require(value.kind == null || value.kind in 0..100)
        require(value.sourceName == null || value.sourceName.length <= 160)
        require(value.source in REVIEW_SOURCES) { "Origem de radar desconhecida." }
        require(RadarCamera.DirectionBasis.entries.any { it.name == value.directionBasis }) { "Convenção de direção desconhecida." }
        require(value.key == value.computedKey()) { "Identidade de radar inconsistente." }
        return JSONObject().put("key", value.key).put("lat", value.lat).put("lon", value.lon).put("source", value.source)
            .nullable("limitKmh", value.limitKmh).nullable("bearing", value.bearing).put("bidirectional", value.bidirectional)
            .nullable("kind", value.kind).put("directionBasis", value.directionBasis).nullable("sourceName", value.sourceName)
            .put("useDirection", value.useDirection)
    }
    fun readCamera(o: JSONObject): ReviewCamera {
        val value = ReviewCamera(o.text("key", 256), o.number("lat"), o.number("lon"), o.text("source", 1),
            o.optionalInt("limitKmh"), o.optionalFloat("bearing"), o.bool("bidirectional", false),
            o.optionalInt("kind"), o.optionalText("directionBasis", 40) ?: "LEGACY", o.optionalText("sourceName", 160), o.bool("useDirection", true))
        cameraJson(value)
        return value
    }
    private fun fixJson(v: ReviewFix): JSONObject {
        coordinate(v.lat, v.lon)
        require(v.atMs >= 0 && v.elapsedMs >= 0 && v.ageMs >= 0)
        require(v.accuracyM == null || v.accuracyM.isFinite() && v.accuracyM >= 0)
        require(v.speedMps == null || v.speedMps.isFinite() && v.speedMps >= 0)
        require(v.bearing == null || v.bearing.isFinite())
        return JSONObject().put("lat", v.lat).put("lon", v.lon).put("atMs", v.atMs).put("elapsedMs", v.elapsedMs)
            .put("ageMs", v.ageMs).nullable("accuracyM", v.accuracyM).nullable("bearing", v.bearing).nullable("speedMps", v.speedMps)
    }
    private fun readFix(o: JSONObject) = ReviewFix(o.number("lat"), o.number("lon"), o.long("atMs"), o.long("elapsedMs"),
        o.long("ageMs"), o.optionalFloat("accuracyM"), o.optionalFloat("bearing"), o.optionalFloat("speedMps")).also { fixJson(it) }
    private fun alertJson(v: ReviewAlert): JSONObject {
        coordinate(v.lat, v.lon)
        require(v.atMs >= 0 && v.origins.size <= 500)
        return JSONObject().put("atMs", v.atMs).put("lat", v.lat).put("lon", v.lon).nullable("limitKmh", v.limitKmh)
            .put("origins", array(v.origins.map(::cameraJson))).nullable("overLimit", v.overLimit)
    }
    private fun readAlert(o: JSONObject) = ReviewAlert(o.long("atMs"), o.number("lat"), o.number("lon"),
        o.optionalInt("limitKmh"), o.getJSONArray("origins").values(500, ::readCamera),
        if (!o.has("overLimit") || o.isNull("overLimit")) null else o.bool("overLimit", false)).also { alertJson(it) }

    fun observationJson(v: ReviewObservation): JSONObject {
        uuid(v.id)
        require(v.state in setOf("collecting", "complete", "incomplete"))
        require(v.createdAtMs >= 0 && v.triggerElapsedMs >= 0 && v.samples.size <= 64 && v.alerts.size <= 32)
        require(v.issue == null || v.issue.length <= 160)
        require(v.position == null || v.position.ageMs <= 3000) { "Posição antiga não pode representar o toque." }
        require(v.state != "complete" || v.position != null) { "Registro completo exige posição." }
        require(v.samples.all { it.elapsedMs in (v.triggerElapsedMs - 5000)..(v.triggerElapsedMs + 5000) }) { "Amostra fora da janela5+5s." }
        return JSONObject().put("id", v.id).put("createdAtMs", v.createdAtMs).put("triggerElapsedMs", v.triggerElapsedMs)
            .nullable("position", v.position?.let(::fixJson)).put("samples", array(v.samples.map(::fixJson)))
            .put("alerts", array(v.alerts.map(::alertJson))).put("state", v.state).nullable("issue", v.issue)
    }
    fun readObservation(o: JSONObject) = ReviewObservation(o.text("id", 36), o.long("createdAtMs"), o.long("triggerElapsedMs"),
        if (o.isNull("position")) null else readFix(o.getJSONObject("position")), o.getJSONArray("samples").values(64, ::readFix),
        o.getJSONArray("alerts").values(32, ::readAlert), o.text("state", 20), o.optionalText("issue", 160)).also { observationJson(it) }

    fun correctionJson(v: ReviewCorrection): JSONObject {
        uuid(v.id); v.observationId?.let(::uuid)
        require(v.revision >= 1 && v.updatedAtMs >= 0 && v.note.length <= 1000)
        require(v.operation in setOf("disable", "relocate", "speed", "revoke")) { "Operação desconhecida." }
        require(v.targets.isNotEmpty() && v.targets.size <= 500 && v.targets.distinctBy { it.key }.size == v.targets.size)
        require(v.newLimitKmh == null || v.operation in setOf("speed", "relocate"))
        require(v.newLimitKmh == null || v.newLimitKmh in 1..300) { "Limite corrigido deve ser inteiro entre 1 e 300 km/h." }
        require(v.operation != "speed" || v.newLimitKmh != null) { "Correção de velocidade exige limite." }
        if (v.operation == "relocate") coordinate(requireNotNull(v.lat), requireNotNull(v.lon))
        else require(v.lat == null && v.lon == null) { "Coordenada nova só é aceita em reposicionamento." }
        return JSONObject().put("id", v.id).put("revision", v.revision).put("updatedAtMs", v.updatedAtMs)
            .put("operation", v.operation).put("targets", array(v.targets.map(::cameraJson)))
            .nullable("lat", v.lat).nullable("lon", v.lon).nullable("newLimitKmh", v.newLimitKmh).put("note", v.note).nullable("observationId", v.observationId)
    }
    private fun readCorrection(o: JSONObject) = ReviewCorrection(o.text("id", 36), o.int("revision"), o.long("updatedAtMs"),
        o.text("operation", 20), o.getJSONArray("targets").values(500, ::readCamera), o.optionalNumber("lat"), o.optionalNumber("lon"),
        o.optionalText("note", 1000) ?: "", o.optionalText("observationId", 36), o.optionalInt("newLimitKmh")).also { correctionJson(it) }

    fun encodeCorrections(values: List<ReviewCorrection>, exportedAtMs: Long): ByteArray {
        require(values.size <= MAX_CORRECTIONS && values.distinctBy { it.id }.size == values.size)
        return bytes(envelope("impulse.radar.corrections", exportedAtMs, values).put("corrections", array(values.map(::correctionJson))))
    }
    fun decodeCorrections(bytes: ByteArray): List<ReviewCorrection> {
        try {
            val root = parse(bytes)
            require(root.int("version") in 1..2 && root.getString("schema") in setOf("impulse.radar.review", "impulse.radar.corrections")) { "Formato ou versão de revisão incompatível." }
            root.long("exportedAtMs")
            val values = root.getJSONArray("corrections").values(MAX_CORRECTIONS, ::readCorrection)
            require(root.int("version") == 2 || values.none { it.operation == "speed" || it.newLimitKmh != null }) { "Correção de velocidade exige formato v2." }
            require(values.distinctBy { it.id }.size == values.size) { "IDs de correção repetidos." }
            return values
        } catch (error: Exception) {
            if (error is IllegalArgumentException) throw error
            throw IllegalArgumentException("Arquivo de correções inválido.", error)
        }
    }
    fun encodeReview(observations: List<ReviewObservation>, cameras: List<ReviewCamera>, corrections: List<ReviewCorrection>, exportedAtMs: Long): ByteArray {
        require(observations.size <= MAX_OBSERVATIONS && observations.distinctBy { it.id }.size == observations.size)
        require(cameras.size <= MAX_CAMERAS && corrections.size <= MAX_CORRECTIONS && corrections.distinctBy { it.id }.size == corrections.size)
        return bytes(envelope("impulse.radar.review", exportedAtMs, corrections).put("observations", array(observations.map(::observationJson)))
            .put("cameras", array(cameras.map(::cameraJson))).put("corrections", array(corrections.map(::correctionJson))))
    }
    internal fun observationBytes(v: ReviewObservation): ByteArray = bytes(observationJson(v))
    internal fun decodeObservation(bytes: ByteArray): ReviewObservation = readObservation(parse(bytes))
}
