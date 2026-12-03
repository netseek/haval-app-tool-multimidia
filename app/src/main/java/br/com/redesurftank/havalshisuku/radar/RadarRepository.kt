package br.com.redesurftank.havalshisuku.radar

import android.content.Context
import android.util.Log
import br.com.redesurftank.havalshisuku.radar.review.RadarReviewFiles
import br.com.redesurftank.havalshisuku.radar.review.ReviewCamera
import br.com.redesurftank.havalshisuku.radar.review.ReviewCorrection
import br.com.redesurftank.havalshisuku.radar.review.ReviewOverlay
import java.io.File

/**
 * The cameras in use: the daily download (files/radar) when there is one, else the copy shipped
 * in the APK (assets/radar). Each source is kept in its own file and merged on load, so a day
 * where only one source updates still merges cleanly.
 */
object RadarRepository {
    private const val TAG = "Radar"
    private const val DIR = "radar"

    data class Status(
        val total: Int,
        val osm: Int,
        val antt: Int,
        val osmUpdated: String,
        val anttUpdated: String,
        /** Still the copy from the APK (no successful download yet). */
        val fromApk: Boolean,
        /** Cameras tied to their OSM road (the rest use the straight-line fallback). */
        val withRoad: Int = 0,
        val roadsUpdated: String = "",
        val maparadar: ImportedStatus = ImportedStatus(),
        val other: ImportedStatus = ImportedStatus()
    ) {
        internal fun imported(source: RadarCamera.Source) = if (source == RadarCamera.Source.MAPARADAR) maparadar else other
    }

    data class ImportedStatus(
        val count: Int = 0,
        val updated: String = "",
        val requested: Boolean = false,
        val active: Boolean = false,
        val matched: Int = 0,
        val conflicts: Int = 0,
        val error: String = "",
        val metadata: OtherRadarMetadata? = null
    )

    private data class Prepared(
        val osm: List<RadarCamera>,
        val antt: List<RadarCamera>,
        val index: RadarIndex,
        val maintenanceCameras: List<RadarCamera>,
        val status: Status,
        val roadCount: Int?,
        val rawCameras: List<RadarCamera>,
        val review: ReviewOverlay.Result,
        val reviewError: String
    )

    @Volatile private var loaded: Prepared? = null

    val osmCameras: List<RadarCamera> get() = loaded?.osm.orEmpty()
    val anttCameras: List<RadarCamera> get() = loaded?.antt.orEmpty()
    val index: RadarIndex? get() = loaded?.index
    val maintenanceCameras: List<RadarCamera> get() = loaded?.maintenanceCameras.orEmpty()
    val status: Status? get() = loaded?.status
    val reviewPendingIds: Set<String> get() = loaded?.review?.pendingIds.orEmpty()
    val reviewError: String get() = loaded?.reviewError.orEmpty()
    val reviewCameras: List<ReviewCamera>
        get() = loaded?.rawCameras.orEmpty().map { ReviewCamera.from(it) }

    internal data class ReviewSnapshot(
        val index: RadarIndex?,
        private val originalsByEffectiveKey: Map<String, List<ReviewCamera>>
    ) {
        fun origins(camera: RadarCamera): List<ReviewCamera> = camera.observations.flatMap { observation ->
            val original = ReviewCamera.from(observation.camera())
            originalsByEffectiveKey[original.key] ?: listOf(original)
        }.distinctBy { it.key }
    }

    internal fun reviewSnapshot(): ReviewSnapshot {
        val current = loaded
        return ReviewSnapshot(current?.index, current?.review?.originalsByEffectiveKey.orEmpty())
    }

    @Synchronized
    internal fun applyReviewCorrections(context: Context, values: List<ReviewCorrection>, expectedToken: String) {
        val store = RadarReviewFiles.store(context)
        require(store.token() == expectedToken) { "As correções mudaram. Abra uma nova prévia." }
        val next = prepare(context, reviewCorrections = values)
        synchronized(store) {
            require(store.token() == expectedToken) { "As correções mudaram. Abra uma nova prévia." }
            store.replaceCorrections(values)
            publish(next)
        }
    }

    fun fileFor(context: Context, source: RadarCamera.Source): File =
        File(File(context.filesDir, DIR), "${source.storageStem}.csv.gz")

    /** `.gzip`, not `.gz`: the build unzips `.gz` assets and renames them. */
    private fun assetFor(source: RadarCamera.Source) = "$DIR/${source.storageStem}.csv.gzip"

    fun roadsFile(context: Context): File = File(File(context.filesDir, DIR), "roads.csv.gz")
    private const val ROADS_ASSET = "$DIR/roads.csv.gzip"

    /** Reads both sources and swaps the index in. Blocking; call off the main thread. */
    @Synchronized fun load(context: Context) = publish(prepare(context))

    private fun marker(context: Context, source: RadarCamera.Source) =
        File(File(context.filesDir, DIR), "${source.storageStem}-enabled.txt")

    @Synchronized
    internal fun changeImported(context: Context, source: RadarCamera.Source, contents: RadarFile.Contents?, include: Boolean?) {
        require(source.isImported)
        require(contents == null || contents.source == source && contents.cameras.all { it.source == source })
        require(contents == null || include == null)
        val prepared = prepare(context, source, contents, include)
        if (contents != null) write(context, contents)
        if (include != null) writeAtomically(marker(context, source), if (include) byteArrayOf(1) else byteArrayOf(0))
        publish(prepared)
    }

    @Synchronized
    internal fun updateOtherMetadata(context: Context, metadata: OtherRadarMetadata) {
        val source = RadarCamera.Source.OTHER
        val current = readDownloaded(context, source) ?: throw java.io.IOException("Importe uma base válida primeiro.")
        changeImported(context, source, current.copy(otherMetadata = metadata), null)
    }

    private fun prepare(
        context: Context,
        changedSource: RadarCamera.Source? = null,
        replacement: RadarFile.Contents? = null,
        include: Boolean? = null,
        reviewCorrections: List<ReviewCorrection>? = null
    ): Prepared {
        val osm = read(context, RadarCamera.Source.OSM)
        val antt = read(context, RadarCamera.Source.ANTT)
        val osmRecords = osm?.first?.cameras.orEmpty()
        val anttRecords = antt?.first?.cameras.orEmpty()
        var maintenance = RadarSources.merge(osmRecords, anttRecords)
        val rawCameras = (osmRecords + anttRecords).toMutableList()
        fun loadImport(source: RadarCamera.Source): ImportedStatus {
            val changed = source == changedSource
            val imported = replacement.takeIf { changed } ?: readDownloaded(context, source)
            val enabled = include.takeIf { changed }
                ?: runCatching { marker(context, source).inputStream().use { it.read() == 1 } }.getOrDefault(false)
            if (changed && include == true) check(imported != null) { "Importe um arquivo válido primeiro." }
            val metadata = if (source == RadarCamera.Source.OTHER)
                imported?.otherMetadata ?: OtherRadarMetadata(OtherRadarMetadata.DEFAULT_NAME) else null
            val cameras = imported?.cameras.orEmpty().let { records ->
                if (enabled && metadata != null) records.map {
                    it.copy(sourceName = metadata.name, useDirection = metadata.useDirection)
                } else records
            }
            val candidate = if (imported != null && (enabled || changed && replacement != null))
                runCatching { MapaRadarMerge.merge(maintenance, cameras) } else null
            if (changed) candidate?.getOrThrow()
            val result = candidate?.getOrNull().takeIf { enabled }
            if (result != null) {
                maintenance = result.cameras
                rawCameras.addAll(cameras)
            }
            val error = when {
                enabled && imported == null -> "Arquivo da base indisponível."
                enabled && candidate?.isFailure == true -> "Não foi possível mesclar a base."
                else -> ""
            }
            return ImportedStatus(imported?.cameras?.size ?: 0, imported?.updated.orEmpty(), enabled,
                result != null, result?.matched ?: 0, result?.limitConflicts ?: 0, error, metadata)
        }

        var maparadar = loadImport(RadarCamera.Source.MAPARADAR)
        var other = loadImport(RadarCamera.Source.OTHER)
        var reviewError = ""
        val corrections = reviewCorrections ?: try {
            RadarReviewFiles.store(context).corrections()
        } catch (_: Exception) {
            reviewError = "Correções pessoais ilegíveis. O arquivo foi preservado."
            emptyList()
        }
        var review = ReviewOverlay.apply(rawCameras, corrections)
        var merged = maintenance
        if (review.cameras != rawCameras) {
            try {
                val effective = review.cameras.groupBy { it.source }
                val publicBases = RadarSources.merge(effective[RadarCamera.Source.OSM].orEmpty(),
                    effective[RadarCamera.Source.ANTT].orEmpty())
                val withMapaRadar = MapaRadarMerge.merge(publicBases, effective[RadarCamera.Source.MAPARADAR].orEmpty())
                val withOther = MapaRadarMerge.merge(withMapaRadar.cameras, effective[RadarCamera.Source.OTHER].orEmpty())
                merged = withOther.cameras
                maparadar = maparadar.copy(matched = withMapaRadar.matched, conflicts = withMapaRadar.limitConflicts)
                other = other.copy(matched = withOther.matched, conflicts = withOther.limitConflicts)
            } catch (failure: IllegalArgumentException) {
                if (reviewCorrections != null) throw failure
                reviewError = "As correções pessoais não puderam ser aplicadas às bases atuais."
                val pending = corrections.filter { it.operation != "revoke" }.map { it.id }.toSet()
                review = ReviewOverlay.Result(rawCameras, pending, emptyMap())
            }
        }
        val roads = readRoads(context)
        val tied = RadarRoads.tie(merged, roads?.snippets.orEmpty())
        val nextStatus = Status(
            total = merged.size,
            osm = osm?.first?.cameras?.size ?: 0,
            antt = antt?.first?.cameras?.size ?: 0,
            osmUpdated = osm?.first?.updated.orEmpty(),
            anttUpdated = antt?.first?.updated.orEmpty(),
            fromApk = osm?.second != false && antt?.second != false,
            withRoad = tied.count { it != null },
            roadsUpdated = roads?.updated.orEmpty(),
            maparadar = maparadar,
            other = other
        )
        return Prepared(osmRecords, anttRecords, RadarIndex(merged, tied), maintenance, nextStatus,
            roads?.snippets?.size, rawCameras, review, reviewError)
    }

    private fun publish(next: Prepared) {
        loaded = next
        Log.w(TAG, "loaded ${next.status.total} cameras (osm=${next.status.osm} antt=${next.status.antt})")
        // Logcat rolls over within minutes on the car: keep a durable trace of what loaded.
        br.com.redesurftank.havalshisuku.diagnostics.ClusterPersistentEventLogger.log(
            "radar_loaded",
            mapOf("total" to next.status.total, "road" to next.status.withRoad,
                "roads" to next.roadCount, "apk" to next.status.fromApk)
        )
    }

    /** Saves freshly built road stretches atomically. */
    fun writeRoads(context: Context, contents: RadarRoads.Contents) = writeAtomically(roadsFile(context), RadarRoads.encode(contents))

    private fun readRoads(context: Context): RadarRoads.Contents? {
        val file = roadsFile(context)
        if (file.isFile) {
            runCatching { file.inputStream().use { RadarRoads.decode(it) } }.getOrNull()
                ?.takeIf { it.snippets.size >= RadarRoads.MIN_SNIPPETS }?.let { return it }
            Log.w(TAG, "unreadable ${file.name}, falling back to the APK copy")
        }
        return runCatching { context.assets.open(ROADS_ASSET).use { RadarRoads.decode(it) } }.getOrNull()
    }

    /** Saves a freshly downloaded source atomically (temp file, then rename). */
    fun write(context: Context, contents: RadarFile.Contents) = writeAtomically(fileFor(context, contents.source), RadarFile.encode(contents))

    private fun writeAtomically(file: File, bytes: ByteArray) = RadarCacheFiles.write(file, bytes)

    /** A corrupt/missing download must not inherit a successful cooldown or ANTT version. */
    fun hasDownloadedSource(context: Context, source: RadarCamera.Source): Boolean =
        readDownloaded(context, source) != null

    private fun readDownloaded(context: Context, source: RadarCamera.Source): RadarFile.Contents? = runCatching {
        val contents = fileFor(context, source).inputStream().use { RadarFile.decode(it) }
        val minimum = when (source) {
            RadarCamera.Source.OSM -> RadarSources.MIN_OSM_CAMERAS
            RadarCamera.Source.ANTT -> RadarSources.MIN_ANTT_CAMERAS
            RadarCamera.Source.MAPARADAR, RadarCamera.Source.OTHER -> 1
        }
        contents?.takeIf { it.source == source && it.cameras.size >= minimum }
    }.getOrNull()

    /** The source's contents and whether they came from the APK. */
    private fun read(context: Context, source: RadarCamera.Source): Pair<RadarFile.Contents, Boolean>? {
        val file = fileFor(context, source)
        if (file.isFile) {
            readDownloaded(context, source)?.let { return it to false }
            Log.w(TAG, "unreadable ${file.name}, falling back to the APK copy")
        }
        return runCatching { context.assets.open(assetFor(source)).use { RadarFile.decode(it) } }
            .getOrNull()?.let { it to true }
    }
}
