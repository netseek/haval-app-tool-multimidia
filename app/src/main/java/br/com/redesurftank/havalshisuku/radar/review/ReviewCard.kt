package br.com.redesurftank.havalshisuku.radar.review

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import br.com.redesurftank.havalshisuku.radar.RadarManager
import br.com.redesurftank.havalshisuku.radar.RadarRepository
import br.com.redesurftank.havalshisuku.ui.components.AppColors
import br.com.redesurftank.havalshisuku.ui.components.StyledCard
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import android.content.Context
import br.com.redesurftank.App
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private data class ReviewImport(val values: List<ReviewCorrection>, val preview: ReviewMergePreview, val local: List<ReviewCorrection>)

@Composable
internal fun RadarReviewCard(storageContext: Context = App.getDeviceProtectedContext()) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val store = remember(storageContext.filesDir) { RadarReviewFiles.store(storageContext) }
    val exports = remember(storageContext.filesDir) { ReviewExportStore(File(storageContext.filesDir, "radar-review/exports")) }
    var expanded by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var observations by remember { mutableStateOf(emptyList<ReviewObservation>()) }
    var corrections by remember { mutableStateOf(emptyList<ReviewCorrection>()) }
    var visibleCount by remember { mutableStateOf(20) }
    var visibleCorrections by remember { mutableStateOf(20) }
    var incoming by remember { mutableStateOf<ReviewImport?>(null) }
    var conflictChoices by remember { mutableStateOf(emptyMap<String, Boolean>()) }
    var visiblePreview by remember { mutableStateOf(20) }
    var revoke by remember { mutableStateOf<ReviewCorrection?>(null) }
    var discard by remember { mutableStateOf<String?>(null) }
    var preparedExport by rememberSaveable { mutableStateOf<String?>(null) }
    var exportSelecting by rememberSaveable { mutableStateOf(false) }

    suspend fun reload() {
        val data = withContext(Dispatchers.IO) { store.observations() to store.corrections() }
        observations = data.first; corrections = data.second
        if (preparedExport == null) preparedExport = withContext(Dispatchers.IO) { exports.pending().firstOrNull() }
    }
    fun refresh() {
        scope.launch {
            busy = true
            try { reload(); message = "" }
            catch (_: Exception) { message = "Não foi possível ler os registros de revisão. Os arquivos foram preservados." }
            finally { busy = false }
        }
    }
    suspend fun exportBytes(): ByteArray = withContext(Dispatchers.IO) {
        val cameras = RadarRepository.reviewCameras
        synchronized(store) {
            ReviewJson.encodeReview(store.observations(), cameras, store.corrections(), System.currentTimeMillis())
        }
    }
    fun apply(values: List<ReviewCorrection>, token: String) {
        busy = true
        RadarManager.applyReviewCorrections(values, token) { result ->
            scope.launch {
                try { reload() } catch (_: Exception) { /* Keep the visible snapshot and the manager result. */ }
                message = result.message
                busy = false
            }
        }
    }

    val exportLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        exportSelecting = false
        val id = preparedExport
        if (uri == null) message = "Exportação cancelada; pacote preparado e registros mantidos."
        else if (id == null) message = "A exportação foi interrompida e não há pacote preparado recuperável. O destino pode estar vazio; exporte novamente."
        else scope.launch {
            busy = true
            try {
                withContext(Dispatchers.IO) {
                    val output = context.contentResolver.openOutputStream(uri, "w") ?: error("Destino indisponível")
                    output.use { exports.copyTo(id, it) }
                    exports.discard(id)
                }
                preparedExport = null
                message = "Pacote de revisão exportado. As marcações foram mantidas na central."
            } catch (_: Exception) { message = "Não foi possível concluir a exportação. Verifique o pendrive; os registros locais foram mantidos." }
            finally { busy = false }
        }
    }
    val importLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        exportSelecting = false
        if (uri != null) scope.launch {
            busy = true
            try {
                incoming = withContext(Dispatchers.IO) {
                    val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytesLimited(ReviewJson.MAX_BYTES) }
                        ?: error("Arquivo indisponível")
                    val values = ReviewJson.decodeCorrections(bytes)
                    synchronized(store) { ReviewImport(values, store.preview(values), store.corrections()) }
                }
                conflictChoices = emptyMap()
                visiblePreview = 20
            } catch (_: Exception) { message = "Arquivo de correções inválido ou indisponível. Nenhum ajuste foi alterado." }
            finally { busy = false }
        }
    }

    StyledCard {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Revisão de radares", color = AppColors.TextPrimary, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
            Text("Marque pontos pelo botão configurável do volante e revise depois. A marcação não silencia alertas.", color = AppColors.TextSecondary)
            TextButton(onClick = { expanded = !expanded; if (expanded) refresh() }, enabled = !busy) {
                Text(if (expanded) "Ocultar revisão" else "Abrir revisão")
            }
            if (expanded) {
                Text("${observations.size} marcações · ${corrections.count { it.operation != "revoke" }} correções pessoais", color = AppColors.TextPrimary)
                if (RadarRepository.reviewError.isNotBlank()) Text(RadarRepository.reviewError, color = MaterialTheme.colorScheme.error)
                if (RadarRepository.reviewPendingIds.isNotEmpty()) Text(
                    "${RadarRepository.reviewPendingIds.size} correções pendentes: confira os alvos e as fontes habilitadas. Não são aplicadas por proximidade.", color = AppColors.TextSecondary)
                Text("Exportar e importar com o carro parado. Selecione o pendrive na janela de arquivos do Android.", color = AppColors.TextSecondary)
                OutlinedButton(onClick = { refresh() }, enabled = !busy && !exportSelecting) { Text("Atualizar lista") }
                Button(enabled = !busy && !exportSelecting, onClick = {
                    scope.launch {
                        busy = true
                        try {
                            if (preparedExport == null) {
                                val bytes = exportBytes()
                                preparedExport = withContext(Dispatchers.IO) { exports.prepare(bytes) }
                            }
                            exportSelecting = true
                            exportLauncher.launch("Impulse_Radar_Revisao_${System.currentTimeMillis()}.json")
                        } catch (_: Exception) {
                            exportSelecting = false
                            message = "Não foi possível preparar o pacote ou abrir o seletor. Os registros foram mantidos."
                        } finally { busy = false }
                    }
                }) { Text(if (preparedExport == null) "Exportar revisão" else "Exportar pacote preparado") }
                if (preparedExport != null) TextButton(enabled = !busy && !exportSelecting, onClick = {
                    val id = preparedExport ?: return@TextButton
                    scope.launch {
                        busy = true
                        try { withContext(Dispatchers.IO) { exports.discard(id) }; preparedExport = null; message = "Cópia de exportação descartada; marcações e correções mantidas." }
                        catch (_: Exception) { message = "Não foi possível descartar a cópia preparada." }
                        finally { busy = false }
                    }
                }) { Text("Descartar cópia preparada (mantém marcações)") }
                OutlinedButton(enabled = !busy && !exportSelecting, onClick = {
                    try { exportSelecting = true; importLauncher.launch(arrayOf("application/json", "text/plain", "*/*")) }
                    catch (_: Exception) { exportSelecting = false; message = "Seletor de arquivos indisponível nesta central." }
                }) { Text("Importar correções") }

                for (observation in observations.take(visibleCount)) {
                    HorizontalDivider()
                    Text(reviewTime(observation.createdAtMs), color = AppColors.TextPrimary)
                    Text(if (observation.position == null) "Sem posição no toque"
                        else "${observation.position.lat}, ${observation.position.lon} · ${if (observation.state == "complete") "completa" else "incompleta"}",
                        color = AppColors.TextSecondary)
                    if (observation.issue != null) Text(reviewIssue(observation.issue), color = AppColors.TextSecondary)
                    Text("${observation.samples.size} posições · ${observation.alerts.size} alertas no contexto", color = AppColors.TextSecondary)
                    TextButton(onClick = { discard = observation.id }, enabled = !busy) { Text("Descartar marcação") }
                }
                if (observations.size > visibleCount) TextButton(onClick = { visibleCount += 20 }) { Text("Mostrar mais marcações") }
                for (correction in corrections.filter { it.operation != "revoke" }.take(visibleCorrections)) {
                    HorizontalDivider()
                    val label = when (correction.operation) { "disable" -> "Desativação"; "speed" -> "Velocidade"; else -> "Reposicionamento" }
                    val age = ((System.currentTimeMillis() - correction.updatedAtMs).coerceAtLeast(0) / 86_400_000)
                    Text("$label · ${correction.targets.size} registros · há $age dias", color = AppColors.TextPrimary)
                    correction.newLimitKmh?.let { Text("Limite corrigido: $it km/h", color = AppColors.TextSecondary) }
                    Text(if (correction.id in RadarRepository.reviewPendingIds) "Pendente de revisão" else "Alvos confirmados", color = AppColors.TextSecondary)
                    if (correction.note.isNotBlank()) Text(correction.note, color = AppColors.TextSecondary)
                    TextButton(onClick = { revoke = correction }, enabled = !busy) { Text("Desfazer correção") }
                }
                if (corrections.count { it.operation != "revoke" } > visibleCorrections) TextButton(onClick = { visibleCorrections += 20 }) { Text("Mostrar mais correções") }
                if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                if (message.isNotBlank()) Text(message, color = AppColors.TextPrimary)
            }
        }
    }

    incoming?.let { selected ->
        AlertDialog(onDismissRequest = { incoming = null }, title = { Text("Mesclar correções pessoais?") },
            text = {
                Column(Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("${selected.preview.additions} novas · ${selected.preview.unchanged} idênticas · ${selected.preview.conflicts.size} conflitos. Ajustes ausentes do arquivo serão mantidos.")
                    for (value in selected.values.take(visiblePreview)) {
                        HorizontalDivider()
                        Text("Arquivo")
                        ReviewCorrectionSummary(value)
                        val id = value.id
                        if (id in selected.preview.conflicts) {
                            val local = selected.local.firstOrNull { it.id == id }
                            Text("Conflito: local ${local?.operation ?: "existente"}, revisão ${local?.revision ?: "?"}; arquivo revisão ${value.revision}.")
                            if (local != null) { Text("Local atual"); ReviewCorrectionSummary(local) }
                            TextButton(onClick = { conflictChoices = conflictChoices + (id to false) }) {
                                Text(if (conflictChoices[id] == false) "✓ Manter local" else "Manter local")
                            }
                            TextButton(onClick = { conflictChoices = conflictChoices + (id to true) }) {
                                Text(if (conflictChoices[id] == true) "✓ Usar arquivo" else "Usar arquivo")
                            }
                        }
                    }
                    if (selected.values.size > visiblePreview) TextButton(onClick = { visiblePreview += 20 }) { Text("Mostrar mais decisões do arquivo") }
                }
            },
            confirmButton = { TextButton(enabled = selected.preview.conflicts.all { it in conflictChoices }, onClick = {
                incoming = null
                scope.launch {
                    busy = true
                    try {
                        val values = withContext(Dispatchers.IO) {
                            store.merged(selected.values, conflictChoices.filterValues { it }.keys, selected.preview.token)
                        }
                        apply(values, selected.preview.token)
                    } catch (_: Exception) { busy = false; message = "As correções mudaram ou o arquivo ficou inválido. Abra a prévia novamente." }
                }
            }) { Text("Confirmar mesclagem") } },
            dismissButton = { TextButton(onClick = { incoming = null }) { Text("Cancelar") } })
    }
    discard?.let { id ->
        AlertDialog(onDismissRequest = { discard = null }, title = { Text("Descartar marcação?") },
            text = { Text("Remove somente esta observação da central. Correções já confirmadas e arquivos exportados permanecem.") },
            confirmButton = { TextButton(onClick = {
                discard = null
                scope.launch { busy = true; try { withContext(Dispatchers.IO) { store.discardObservation(id) }; reload() }
                    catch (_: Exception) { message = "Não foi possível descartar a marcação." } finally { busy = false } }
            }) { Text("Descartar") } }, dismissButton = { TextButton(onClick = { discard = null }) { Text("Cancelar") } })
    }
    revoke?.let { value ->
        AlertDialog(onDismissRequest = { revoke = null }, title = { Text("Desfazer correção pessoal?") },
            text = { Text("Os registros originais voltam a valer se ainda estiverem nas bases habilitadas. Esta reversão também será exportada.") },
            confirmButton = { TextButton(onClick = {
                revoke = null
                scope.launch {
                    busy = true
                    try {
                        val pair = withContext(Dispatchers.IO) {
                            synchronized(store) {
                                val values = store.corrections()
                                val current = values.firstOrNull { it.id == value.id }
                                require(current == value) { "Correção alterada" }
                                store.token() to values.map { if (it.id == value.id) it.copy(operation = "revoke", lat = null, lon = null, newLimitKmh = null,
                                    revision = Math.addExact(it.revision, 1), updatedAtMs = System.currentTimeMillis()) else it }
                            }
                        }
                        apply(pair.second, pair.first)
                    } catch (_: Exception) { busy = false; message = "Não foi possível desfazer. Atualize a lista e tente novamente." }
                }
            }) { Text("Desfazer") } }, dismissButton = { TextButton(onClick = { revoke = null }) { Text("Cancelar") } })
    }
}


private fun reviewTime(ms: Long): String = SimpleDateFormat("dd/MM/yyyy HH:mm:ss", Locale("pt", "BR")).format(Date(ms))

private fun reviewIssue(issue: String): String = when (issue) {
    "gps_unavailable" -> "GPS indisponível no toque."
    "gps_stale" -> "Não havia uma posição GPS recente no toque."
    "gps_context_incomplete" -> "O GPS não cobriu todo o trecho de 5 segundos antes e depois."
    "collecting_context" -> "Trecho posterior ainda não confirmado; a coleta pode ter sido interrompida."
    "context_limit" -> "O contexto atingiu seu limite de armazenamento."
    "tracking_stopped", "radar_disabled" -> "A coleta do trecho foi interrompida ao parar o radar."
    "simulation_started" -> "A coleta real foi interrompida pela simulação."
    else -> "Contexto incompleto; confira a marcação no mapa."
}

@Composable
private fun ReviewCorrectionSummary(value: ReviewCorrection) {
    var details by remember(value.id, value.revision) { mutableStateOf(false) }
    val label = when (value.operation) { "disable" -> "Desativar"; "relocate" -> "Reposicionar"; "speed" -> "Corrigir velocidade"; else -> "Desfazer" }
    Text("$label · ${value.id.take(8)} · ${value.targets.size} registros", fontWeight = FontWeight.SemiBold)
    Text("Revisão ${value.revision} · ${reviewTime(value.updatedAtMs)}")
    value.newLimitKmh?.let { Text("Limite corrigido: $it km/h") }
    if (value.operation == "relocate") Text("Posição corrigida: ${value.lat}, ${value.lon}")
    if (value.note.isNotBlank()) Text(value.note)
    for (target in value.targets.take(if (details) value.targets.size else 3)) {
        val source = when (target.source) { "o" -> "OSM"; "a" -> "ANTT"; "m" -> "MapaRadar"; else -> target.sourceName ?: "Outros" }
        Text("$source · ${target.lat}, ${target.lon} · tipo ${target.kind ?: "?"} · limite ${target.limitKmh ?: "?"} · direção ${target.bearing ?: "?"} (${target.directionBasis})")
    }
    if (value.targets.size > 3) TextButton(onClick = { details = !details }) { Text(if (details) "Resumir alvos" else "Mostrar todos os alvos") }
}
