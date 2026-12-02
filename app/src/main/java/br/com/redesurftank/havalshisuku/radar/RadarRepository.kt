package br.com.redesurftank.havalshisuku.radar

import android.content.Context
import android.util.Log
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

    private data class Prepared(val osm: List<RadarCamera>, val antt: List<RadarCamera>,
        val index: RadarIndex, val status: Status, val roadCount: Int?)

    /** The sources as last loaded, for the monthly roads refresh (which needs every camera). */
    @Volatile
    var osmCameras: List<RadarCamera> = emptyList()
        private set
    @Volatile
    var anttCameras: List<RadarCamera> = emptyList()
        private set

    @Volatile
    var index: RadarIndex? = null
        private set

    @Volatile
    var status: Status? = null
        private set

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
        include: Boolean? = null
    ): Prepared {
        val osm = read(context, RadarCamera.Source.OSM)
        val antt = read(context, RadarCamera.Source.ANTT)
        val osmRecords = osm?.first?.cameras.orEmpty()
        val anttRecords = antt?.first?.cameras.orEmpty()
        var merged = RadarSources.merge(osmRecords, anttRecords)
        fun loadImport(source: RadarCamera.Source): ImportedStatus {
            val changed = source == changedSource
            val imported = replacement.takeIf { changed } ?: readDownloaded(context, source)
            val enabled = include.takeIf { changed }
                ?: runCatching { marker(context, source).inputStream().use { it.read() == 1 } }.getOrDefault(false)
            if (changed && include == true) check(imported != null) { "Importe um arquivo válido primeiro." }
            val metadata = if (source == RadarCamera.Source.OTHER)
                imported?.otherMetadata ?: OtherRadarMetadata(OtherRadarMetadata.DEFAULT_NAME) else null
            val candidate = if (imported != null && (enabled || changed && replacement != null)) {
                runCatching {
                    val cameras = if (metadata != null) imported.cameras.map {
                        it.copy(sourceName = metadata.name, useDirection = metadata.useDirection)
                    } else imported.cameras
                    MapaRadarMerge.merge(merged, cameras)
                }
            } else null
            if (changed) candidate?.getOrThrow()
            val result = candidate?.getOrNull().takeIf { enabled }
            if (result != null) merged = result.cameras
            val error = when {
                enabled && imported == null -> "Arquivo da base indisponível."
                enabled && candidate?.isFailure == true -> "Não foi possível mesclar a base."
                else -> ""
            }
            return ImportedStatus(imported?.cameras?.size ?: 0, imported?.updated.orEmpty(), enabled,
                result != null, result?.matched ?: 0, result?.limitConflicts ?: 0, error, metadata)
        }

        val maparadar = loadImport(RadarCamera.Source.MAPARADAR)
        val other = loadImport(RadarCamera.Source.OTHER)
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
        return Prepared(osmRecords, anttRecords, RadarIndex(merged, tied), nextStatus, roads?.snippets?.size)
    }

    private fun publish(next: Prepared) {
        osmCameras = next.osm
        anttCameras = next.antt
        index = next.index
        status = next.status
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
