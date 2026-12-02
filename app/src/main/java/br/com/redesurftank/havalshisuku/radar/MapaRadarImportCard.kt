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
internal fun RadarCustomImportCard(source: RadarCamera.Source, status: RadarRepository.Status?, onChanged: () -> Unit) {
    val resolver = LocalContext.current.contentResolver
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var feedback by remember { mutableStateOf("") }
    var pending by remember { mutableStateOf<MapaRadarCsv.Result?>(null) }
    var showUrl by remember { mutableStateOf(false) }
    var url by remember { mutableStateOf("") }
    val downloader = remember { RadarImportDownloader() }
    val other = source == RadarCamera.Source.OTHER
    val data = status?.imported(source) ?: RadarRepository.ImportedStatus()
    var name by remember(data.metadata) { mutableStateOf(data.metadata?.name ?: OtherRadarMetadata.DEFAULT_NAME) }
    var useDirection by remember(data.metadata) { mutableStateOf(data.metadata?.useDirection == true) }
    val validMetadata = !other || OtherRadarMetadata.isValidName(name.trim())
    val label = if (other) "Outros" else "MapaRadar"

    fun metadata() = if (other) OtherRadarMetadata.create(name, useDirection) else null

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
                input.use { MapaRadarCsv.parse(it, source) { worker.ensureActive() } }
            }
        }
    }

    StyledCard {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(label, color = AppColors.TextPrimary)
            if (other) {
                OutlinedTextField(value = name, onValueChange = { name = it.take(OtherRadarMetadata.MAX_NAME_LENGTH) },
                    enabled = !busy, singleLine = true, isError = !validMetadata, label = { Text("Nome da base") })
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Switch(checked = useDirection, onCheckedChange = { useDirection = it }, enabled = !busy)
                    Text("Usar direção quando o arquivo informar o sentido de circulação fiscalizado",
                        color = AppColors.TextSecondary)
                }
                if (data.count > 0) TextButton(enabled = !busy && validMetadata && metadata() != data.metadata, onClick = {
                    val settings = metadata() ?: return@TextButton
                    execute("Nome e direção salvos.") {
                        withContext(Dispatchers.IO) {
                            RadarRepository.updateOtherMetadata(App.getDeviceProtectedContext(), settings)
                        }
                    }
                }) { Text("Salvar nome e direção") }
            }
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
                            RadarRepository.changeImported(App.getDeviceProtectedContext(), source, null, include)
                        }
                    } })
                Text("Incluir ${if (other) data.metadata?.name ?: label else label} nos alertas", color = AppColors.TextPrimary)
            }
            if (data.count > 0) Text("${data.count} registros importados em ${data.updated.take(10)}.", color = AppColors.TextSecondary)
            if (data.active) Text("${data.matched} mesclados · ${data.conflicts} limites divergentes (mantido o existente).",
                color = AppColors.TextSecondary)
            if (data.error.isNotEmpty()) Text(data.error, color = AppColors.TextSecondary)
            if (feedback.isNotEmpty()) Text(feedback, color = AppColors.TextPrimary)
        }
    }

    if (showUrl) AlertDialog(onDismissRequest = { showUrl = false; url = "" },
        title = { Text("Importar base $label por URL") },
        text = { OutlinedTextField(value = url, onValueChange = { url = it }, label = { Text("URL HTTPS direta") },
            singleLine = true) },
        confirmButton = { TextButton(enabled = url.isNotBlank(), onClick = {
            val address = url
            showUrl = false
            url = ""
            execute { pending = downloader.download(address, source) }
        }) { Text("Validar arquivo") } },
        dismissButton = { TextButton(onClick = { showUrl = false; url = "" }) { Text("Cancelar") } })

    pending?.let { parsed ->
        AlertDialog(onDismissRequest = { pending = null },
            title = { Text("Importar base $label?") },
            text = { Text("${parsed.cameras.size} registros únicos. Substitui o arquivo da base $label.") },
            confirmButton = { TextButton(enabled = validMetadata, onClick = {
                val settings = metadata()
                pending = null
                execute("Base $label salva.") {
                    withContext(Dispatchers.IO) {
                        val contents = RadarFile.Contents(source, Instant.now().toString(), parsed.cameras, settings)
                        RadarRepository.changeImported(App.getDeviceProtectedContext(), source, contents, null)
                    }
                }
            }) { Text("Importar") } },
            dismissButton = { TextButton(onClick = { pending = null }) { Text("Cancelar") } })
    }
}
