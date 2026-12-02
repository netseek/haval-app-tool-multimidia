package br.com.redesurftank.havalshisuku.radar.review

import android.util.AtomicFile
import java.io.File
import java.util.UUID

/** Recoverable derived snapshot for the external document picker, not an observation log. */
class ReviewExportStore(private val root: File) {
    private fun file(id: String): File {
        require(UUID.fromString(id).toString() == id)
        return File(root, "$id.json")
    }
    @Synchronized fun prepare(bytes: ByteArray): String {
        require(bytes.isNotEmpty() && bytes.size <= ReviewJson.MAX_BYTES)
        check(root.isDirectory || root.mkdirs()) { "Não foi possível preparar a exportação." }
        // A few interrupted picker sessions can be recovered; never grow without a limit.
        require(pending().size < 4) { "Há exportações preparadas pendentes. Conclua ou descarte essas cópias antes de preparar outra." }
        val id = UUID.randomUUID().toString()
        val atomic = AtomicFile(file(id))
        val output = atomic.startWrite()
        try { output.write(bytes); atomic.finishWrite(output) }
        catch (failure: Exception) { atomic.failWrite(output); throw failure }
        return id
    }
    @Synchronized fun copyTo(id: String, output: java.io.OutputStream) {
        AtomicFile(file(id)).openRead().use { input ->
            require(input.channel.size() in 1..ReviewJson.MAX_BYTES.toLong()) { "Pacote preparado inválido." }
            input.copyTo(output)
        }
        output.flush()
    }
    @Synchronized fun discard(id: String) = AtomicFile(file(id)).delete()
    @Synchronized fun pending(): List<String> = root.listFiles().orEmpty()
        .filter { it.name.endsWith(".json") || it.name.endsWith(".json.bak") }
        .map { it.name.removeSuffix(".bak").removeSuffix(".json") }.distinct()
        .filter { runCatching { UUID.fromString(it).toString() == it }.getOrDefault(false) }
}
