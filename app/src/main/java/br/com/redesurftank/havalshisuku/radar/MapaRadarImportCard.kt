package br.com.redesurftank.havalshisuku.radar

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import br.com.redesurftank.App
import br.com.redesurftank.havalshisuku.ui.components.AppColors
import br.com.redesurftank.havalshisuku.ui.components.StyledCard
import java.io.IOException
import java.time.Instant
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun MapaRadarImportCard(status: RadarRepository.Status?, onChanged: () -> Unit) {
    val resolver = LocalContext.current.contentResolver
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var feedback by remember { mutableStateOf("") }
    var pending by remember { mutableStateOf<MapaRadarCsv.Result?>(null) }
    var showUrl by remember { mutableStateOf(false) }
    var url by remember { mutableStateOf("") }
    val downloader = remember { RadarImportDownloader() }
    val source = RadarCamera.Source.MAPARADAR

    fun execute(success: String = "", operation: suspend () -> Unit) {
        busy = true
        feedback = "Processando…"
        scope.launch {
            try {
                operation()
                feedback = success
                onChanged()
            } catch (_: TimeoutCancellationException) {
                feedback = "Tempo limite ao baixar a base."
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                feedback = when (error) {
                    is MapaRadarCsv.InvalidFile, is RadarImportDownloader.Failure -> error.message.orEmpty()
                    else -> "Operação interrompida. A base anterior foi mantida."
                }
            } finally {
                busy = false
            }
        }
    }

    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) execute {
            pending = withContext(Dispatchers.IO) {
                val worker = coroutineContext
                val input = resolver.openInputStream(uri) ?: throw IOException("Arquivo indisponível.")
                input.use { MapaRadarCsv.parse(it) { worker.ensureActive() } }
            }
        }
    }

    val data = status?.maparadar ?: RadarRepository.ImportedStatus()
    StyledCard {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("MapaRadar", color = AppColors.TextPrimary)
            Text("Importe um CSV/TXT no formato iGO/speedcam.", color = AppColors.TextSecondary)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Button(enabled = !busy, onClick = {
                    try { launcher.launch(arrayOf("*/*")) } catch (_: Exception) {
                        feedback = "Seletor de arquivos indisponível."
                    }
                }) { Text("Importar arquivo") }
                TextButton(enabled = !busy, onClick = { showUrl = true }) { Text("Importar por URL") }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Switch(checked = data.requested, enabled = !busy && (data.count > 0 || data.requested),
                    onCheckedChange = { include -> execute("Preferência salva.") {
                        withContext(Dispatchers.IO) {
                            RadarRepository.changeMaparadar(App.getDeviceProtectedContext(), null, include)
                        }
                    } })
                Text("Incluir MapaRadar nos alertas", color = AppColors.TextPrimary)
            }
            if (data.count > 0) Text("${data.count} registros importados em ${data.updated.take(10)}.", color = AppColors.TextSecondary)
            if (data.active) Text("${data.matched} mesclados · ${data.conflicts} limites divergentes (mantido o existente).",
                color = AppColors.TextSecondary)
            if (data.error.isNotEmpty()) Text(data.error, color = AppColors.TextSecondary)
            if (feedback.isNotEmpty()) Text(feedback, color = AppColors.TextPrimary)
        }
    }

    if (showUrl) AlertDialog(onDismissRequest = { showUrl = false; url = "" },
        title = { Text("Importar MapaRadar por URL") },
        text = { OutlinedTextField(value = url, onValueChange = { url = it }, label = { Text("URL HTTPS direta") },
            singleLine = true) },
        confirmButton = { TextButton(enabled = url.isNotBlank(), onClick = {
            val address = url
            showUrl = false
            url = ""
            execute { pending = downloader.download(address) }
        }) { Text("Validar arquivo") } },
        dismissButton = { TextButton(onClick = { showUrl = false; url = "" }) { Text("Cancelar") } })

    pending?.let { parsed ->
        AlertDialog(onDismissRequest = { pending = null },
            title = { Text("Importar base MapaRadar?") },
            text = { Text("${parsed.cameras.size} registros únicos. Substitui o arquivo MapaRadar atual.") },
            confirmButton = { TextButton(onClick = {
                pending = null
                execute("Base MapaRadar salva.") {
                    withContext(Dispatchers.IO) {
                        val contents = RadarFile.Contents(source, Instant.now().toString(), parsed.cameras)
                        RadarRepository.changeMaparadar(App.getDeviceProtectedContext(), contents, null)
                    }
                }
            }) { Text("Importar") } },
            dismissButton = { TextButton(onClick = { pending = null }) { Text("Cancelar") } })
    }
}
