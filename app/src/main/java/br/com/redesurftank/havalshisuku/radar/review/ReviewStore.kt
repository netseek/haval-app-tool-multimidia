package br.com.redesurftank.havalshisuku.radar.review

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.security.MessageDigest
import java.util.UUID

/** User-owned records, deliberately outside diagnostic retention. Call on a storage worker. */
class ReviewStore(private val root: File) {
    private val observationDir get() = File(root, "observations")
    private val correctionFile get() = File(root, "corrections.json")
    private fun observationFile(id: String): File {
        require(UUID.fromString(id).toString() == id) { "Identificador inválido." }
        return File(observationDir, "$id.json")
    }
    private fun write(file: File, bytes: ByteArray) {
        require(bytes.size <= ReviewJson.MAX_BYTES)
        check(file.parentFile?.let { it.isDirectory || it.mkdirs() } == true) { "Não foi possível preparar o armazenamento de revisão." }
        val atomic = AtomicFile(file)
        val stream = atomic.startWrite()
        try { stream.write(bytes); atomic.finishWrite(stream) }
        catch (error: Exception) { atomic.failWrite(stream); throw error }
    }
    private fun read(file: File): ByteArray = AtomicFile(file).openRead().use { input ->
        val bytes = input.readBytesLimited(ReviewJson.MAX_BYTES)
        bytes
    }
    @Synchronized fun saveObservation(value: ReviewObservation) {
        val file = observationFile(value.id)
        require(file.exists() || File(file.path + ".bak").exists() || observationFiles().size < ReviewJson.MAX_OBSERVATIONS) { "Limite de marcações atingido; exporte e descarte registros revisados." }
        write(file, ReviewJson.observationBytes(value))
    }
    /** Completion must not resurrect a mark discarded while its trailing window was open. */
    @Synchronized fun updateObservation(value: ReviewObservation): Boolean {
        val file = observationFile(value.id)
        if (!file.exists() && !File(file.path + ".bak").exists()) return false
        write(file, ReviewJson.observationBytes(value))
        return true
    }
    private fun observationFiles(): List<File> = observationDir.listFiles().orEmpty()
        .filter { it.name.endsWith(".json") || it.name.endsWith(".json.bak") }
        .map { File(it.parentFile, it.name.removeSuffix(".bak")) }.distinctBy { it.name }
    @Synchronized fun observations(): List<ReviewObservation> = observationFiles()
        .also { require(it.size <= ReviewJson.MAX_OBSERVATIONS) { "Limite de observações excedido." } }
        .map { ReviewJson.decodeObservation(read(it)) }.sortedByDescending { it.createdAtMs }
    @Synchronized fun discardObservation(id: String) { AtomicFile(observationFile(id)).delete() }
    @Synchronized fun corrections(): List<ReviewCorrection> {
        if (!correctionFile.exists() && !File(correctionFile.path + ".bak").exists()) return emptyList()
        return ReviewJson.decodeCorrections(read(correctionFile))
    }
    @Synchronized fun token(): String = MessageDigest.getInstance("SHA-256")
        .digest(ReviewJson.encodeCorrections(corrections().sortedBy { it.id }, 0)).joinToString("") { "%02x".format(it) }
    @Synchronized fun preview(incoming: List<ReviewCorrection>): ReviewMergePreview {
        ReviewJson.encodeCorrections(incoming, 0)
        val current = corrections().associateBy { it.id }
        return ReviewMergePreview(token(), incoming.count { it.id !in current }, incoming.count { it == current[it.id] },
            incoming.filter { it.id in current && it != current[it.id] }.map { it.id })
    }
    @Synchronized fun merged(incoming: List<ReviewCorrection>, replaceConflicts: Set<String>, expectedToken: String): List<ReviewCorrection> {
        require(token() == expectedToken) { "As correções mudaram. Abra a prévia novamente." }
        val preview = preview(incoming)
        require(replaceConflicts.all { it in preview.conflicts })
        val values = corrections().associateBy { it.id }.toMutableMap()
        incoming.forEach { if (it.id !in values || it.id in replaceConflicts) values[it.id] = it }
        return values.values.sortedBy { it.id }.also { ReviewJson.encodeCorrections(it, 0) }
    }
    @Synchronized fun replaceCorrections(values: List<ReviewCorrection>) = write(correctionFile,
        ReviewJson.encodeCorrections(values.sortedBy { it.id }, System.currentTimeMillis()))
}

internal fun java.io.InputStream.readBytesLimited(maxBytes: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(16 * 1024)
    while (true) {
        val count = read(buffer)
        if (count < 0) break
        require(out.size().toLong() + count <= maxBytes) { "Arquivo excede o limite permitido." }
        out.write(buffer, 0, count)
    }
    return out.toByteArray()
}

object RadarReviewFiles {
    private val stores = HashMap<String, ReviewStore>()
    /** One lock per app storage root, shared by capture, UI and database commits. */
    @Synchronized fun store(context: Context): ReviewStore {
        val root = File(context.filesDir, "radar-review")
        return stores.getOrPut(root.absolutePath) { ReviewStore(root) }
    }
}
