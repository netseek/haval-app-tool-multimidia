package br.com.redesurftank.havalshisuku.ui.components

import android.content.SharedPreferences
import android.widget.Toast
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.edit
import br.com.redesurftank.havalshisuku.managers.AndroidAutoClusterController
import br.com.redesurftank.havalshisuku.models.SharedPreferencesKeys
import br.com.redesurftank.havalshisuku.models.TbtOwner
import br.com.redesurftank.havalshisuku.models.ThemeTurnByTurn
import br.com.redesurftank.havalshisuku.projectors.TbtHostCard
import br.com.redesurftank.havalshisuku.projectors.TbtHostCardPolicy
import br.com.redesurftank.havalshisuku.projectors.TbtHostCardPolicy.Position
import br.com.redesurftank.havalshisuku.projectors.TbtHostCardPolicy.Style
import br.com.redesurftank.havalshisuku.projectors.TbtHostCardSettings
import kotlin.math.roundToInt

/**
 * Telas: the cluster's turn-by-turn card (docs/architecture/tbt-host-card.md). The switch is the
 * existing CLUSTER_SHOW_NAVIGATION and works on every theme; position, size and style apply to
 * Impulse's own card, on themes that declare `<TurnByTurn owner="host"/>`.
 */
@Composable
fun TbtCardSection(
    prefs: SharedPreferences,
    themeTurnByTurn: ThemeTurnByTurn?,
    isLegacySport: Boolean,
    enabled: Boolean,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    var settings by remember { mutableStateOf(TbtHostCardSettings.read(prefs)) }
    fun reload() { settings = TbtHostCardSettings.read(prefs) }
    val owner = TbtHostCardPolicy.resolveOwner(themeTurnByTurn, isLegacySport)
    val hostDraws = owner == TbtOwner.HOST
    val layoutEnabled = enabled && settings.enabled && hostDraws

    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(72.dp)
                .background(ImpTokens.TrackOff, RoundedCornerShape(8.dp))
                .clickable(enabled = enabled) {
                    val next = !settings.enabled
                    prefs.edit { putBoolean(SharedPreferencesKeys.CLUSTER_SHOW_NAVIGATION.key, next) }
                    AndroidAutoClusterController.onNavigationSettingChanged()
                    reload()
                }
                .padding(horizontal = 20.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text("Card de navegação no cluster", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                Text(
                    "Curva a curva do Android Auto e do CarPlay. O HUD e o radar não mudam.",
                    color = ImpTokens.TextSecondary,
                    fontSize = 12.sp
                )
            }
            Switch(
                checked = settings.enabled,
                enabled = enabled,
                onCheckedChange = null,
                colors = SwitchDefaults.colors(checkedThumbColor = Color.White, checkedTrackColor = ImpTokens.Accent),
                modifier = Modifier.padding(start = 16.dp, end = 8.dp)
            )
        }

        Text(
            when (owner) {
                TbtOwner.HOST -> "Este tema usa o card do Impulse: ajuste posição, tamanho e estilo abaixo."
                TbtOwner.THEME -> "Este tema desenha o próprio card (posição e estilo definidos pelo tema)."
                TbtOwner.NONE -> "Este tema não mostra card de navegação."
            },
            color = ImpTokens.TextSecondary,
            fontSize = 13.sp,
            modifier = Modifier.padding(horizontal = 4.dp)
        )

        if (hostDraws) {
            val placement = TbtHostCardPolicy.placement(settings, themeTurnByTurn)
            TbtPlacementPreview(placement, settings.style, settings.opacityPercent, layoutEnabled)

            TbtChipsRow(
                title = "Posição",
                labels = listOf("Padrão do tema", "Topo", "Centro", "Base", "Personalizada"),
                selected = Position.entries.indexOf(settings.position),
                enabled = layoutEnabled
            ) { i ->
                val position = Position.entries[i]
                prefs.edit {
                    putString(SharedPreferencesKeys.CLUSTER_TBT_POSITION.key, position.wire)
                    if (position == Position.CUSTOM && !prefs.contains(SharedPreferencesKeys.CLUSTER_TBT_X.key)) {
                        // Start the custom position from where the card is now.
                        putInt(SharedPreferencesKeys.CLUSTER_TBT_X.key, placement.centerX)
                        putInt(SharedPreferencesKeys.CLUSTER_TBT_Y.key, placement.top)
                    }
                }
                reload()
            }

            if (settings.position == Position.CUSTOM) {
                TbtSliderRow(
                    title = "Horizontal",
                    value = settings.customCenterX,
                    range = 0..TbtHostCardPolicy.CANVAS_WIDTH,
                    step = 10,
                    shown = "${placement.centerX} px",
                    enabled = layoutEnabled
                ) {
                    prefs.edit { putInt(SharedPreferencesKeys.CLUSTER_TBT_X.key, it) }
                    reload()
                }
                TbtSliderRow(
                    title = "Vertical",
                    value = settings.customTop,
                    range = 0..TbtHostCardPolicy.CANVAS_HEIGHT,
                    step = 10,
                    shown = "${placement.top} px",
                    enabled = layoutEnabled
                ) {
                    prefs.edit { putInt(SharedPreferencesKeys.CLUSTER_TBT_Y.key, it) }
                    reload()
                }
            }

            TbtSliderRow(
                title = "Tamanho",
                value = settings.scalePercent,
                range = TbtHostCardPolicy.MIN_SCALE..TbtHostCardPolicy.MAX_SCALE,
                step = 5,
                shown = "${placement.scalePercent} %",
                enabled = layoutEnabled
            ) {
                prefs.edit { putInt(SharedPreferencesKeys.CLUSTER_TBT_SCALE.key, it) }
                reload()
            }

            val styles = listOf(Style.GLASS, Style.SOLID, Style.THEME, Style.GLASS_BLUR)
            TbtChipsRow(
                title = "Estilo",
                labels = listOf("Vidro escuro", "Sólido", "Do tema", "Desfoque (experimental)"),
                selected = styles.indexOf(settings.style),
                enabled = layoutEnabled
            ) { i ->
                prefs.edit { putString(SharedPreferencesKeys.CLUSTER_TBT_STYLE.key, styles[i].wire) }
                reload()
            }
            Text(
                when (settings.style) {
                    Style.GLASS -> "Fundo escuro translúcido, com borda fina e brilho no topo. Leve para o cluster."
                    Style.SOLID -> "Fundo escuro opaco."
                    Style.THEME -> "O visual que o tema define para o card."
                    Style.GLASS_BLUR -> "Desfoca só os gráficos do tema atrás do card; sobre o mapa do Android Auto/CarPlay fica igual ao vidro. Custa processamento a cada quadro."
                },
                color = if (settings.style == Style.GLASS_BLUR) ImpTokens.Attention else ImpTokens.TextSecondary,
                fontSize = 12.sp,
                modifier = Modifier.padding(horizontal = 4.dp)
            )

            if (settings.style == Style.GLASS || settings.style == Style.GLASS_BLUR) {
                TbtSliderRow(
                    title = "Opacidade do fundo",
                    value = settings.opacityPercent,
                    range = TbtHostCardPolicy.MIN_OPACITY..TbtHostCardPolicy.MAX_OPACITY,
                    step = 1,
                    shown = "${settings.opacityPercent.coerceIn(TbtHostCardPolicy.MIN_OPACITY, TbtHostCardPolicy.MAX_OPACITY)} %",
                    enabled = layoutEnabled
                ) {
                    prefs.edit { putInt(SharedPreferencesKeys.CLUSTER_TBT_OPACITY.key, it) }
                    reload()
                }
            }

            OutlinedButton(
                enabled = layoutEnabled,
                onClick = {
                    if (!TbtHostCard.requestSample()) {
                        Toast.makeText(context, "O cluster não está mostrando um tema com o card do Impulse.", Toast.LENGTH_SHORT).show()
                    }
                }
            ) {
                Text("Mostrar no cluster por 15 s", color = if (layoutEnabled) Color.White else ImpTokens.TextMuted)
            }
        }
    }
}

/** The 1920x720 cluster, with the OEM no-draw zones in red and the card where it will be. */
@Composable
private fun TbtPlacementPreview(
    placement: TbtHostCardPolicy.Placement,
    style: Style,
    opacityPercent: Int,
    enabled: Boolean
) {
    val fillAlpha = when (style) {
        Style.SOLID -> 1f
        else -> opacityPercent.coerceIn(TbtHostCardPolicy.MIN_OPACITY, TbtHostCardPolicy.MAX_OPACITY) / 100f
    }
    Canvas(
        modifier = Modifier
            .fillMaxWidth()
            .aspectRatio(TbtHostCardPolicy.CANVAS_WIDTH / TbtHostCardPolicy.CANVAS_HEIGHT.toFloat())
            .clip(RoundedCornerShape(8.dp))
            .background(Color(0xFF05070B))
    ) {
        val k = size.width / TbtHostCardPolicy.CANVAS_WIDTH
        // A hint of the map / theme behind, so the translucency reads.
        drawRect(Color(0xFF1B2A3A), topLeft = Offset(560 * k, 0f), size = Size(800 * k, size.height))
        TbtHostCardPolicy.OEM_ZONES.forEach { z ->
            drawRect(Color(0x55EF4444), topLeft = Offset(z.x * k, z.y * k), size = Size(z.width * k, z.height * k))
        }
        val box = placement.box()
        val scale = placement.scale.toFloat()
        val cardH = 152 * scale * k
        val lanesTop = box.y * k + cardH - 20 * scale * k
        val lanesW = 200 * scale * k
        drawRoundRect(
            Color(0xFF080C14).copy(alpha = fillAlpha),
            topLeft = Offset(box.x * k + (box.width * k - lanesW) / 2, lanesTop),
            size = Size(lanesW, box.height * k - (lanesTop - box.y * k)),
            cornerRadius = CornerRadius(10 * k)
        )
        drawRoundRect(
            Color(0xFF080C14).copy(alpha = fillAlpha),
            topLeft = Offset(box.x * k, box.y * k),
            size = Size(box.width * k, cardH),
            cornerRadius = CornerRadius(22 * scale * k)
        )
        drawRoundRect(
            (if (enabled) Color.White else ImpTokens.TextMuted).copy(alpha = 0.5f),
            topLeft = Offset(box.x * k, box.y * k),
            size = Size(box.width * k, cardH),
            cornerRadius = CornerRadius(22 * scale * k),
            style = Stroke(width = 1.5f)
        )
    }
}

@Composable
private fun TbtChipsRow(title: String, labels: List<String>, selected: Int, enabled: Boolean, onSelect: (Int) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
        Text(title, color = if (enabled) Color.White else ImpTokens.TextMuted, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        Row(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())
        ) {
            labels.forEachIndexed { i, label ->
                val on = i == selected
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(16.dp))
                        .background(if (on && enabled) ImpTokens.Accent.copy(alpha = 0.25f) else Color.Transparent)
                        .border(1.dp, if (on && enabled) ImpTokens.Accent else ImpTokens.TrackOff, RoundedCornerShape(16.dp))
                        .clickable(enabled = enabled) { onSelect(i) }
                        .padding(horizontal = 14.dp, vertical = 8.dp)
                ) {
                    Text(
                        label,
                        color = if (!enabled) ImpTokens.TextMuted else if (on) Color.White else ImpTokens.TextSecondary,
                        fontSize = 14.sp,
                        fontWeight = if (on) FontWeight.Bold else FontWeight.Normal
                    )
                }
            }
        }
    }
}

@Composable
private fun TbtSliderRow(
    title: String,
    value: Int,
    range: IntRange,
    step: Int,
    shown: String,
    enabled: Boolean,
    onChange: (Int) -> Unit
) {
    var v by remember(value) { mutableFloatStateOf(value.coerceIn(range.first, range.last).toFloat()) }
    val snap = { f: Float -> ((f / step).roundToInt() * step).coerceIn(range.first, range.last) }
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Text(
            title,
            color = if (enabled) Color.White else ImpTokens.TextMuted,
            fontSize = 15.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.width(170.dp)
        )
        Slider(
            value = v,
            onValueChange = { v = snap(it).toFloat() },
            onValueChangeFinished = { onChange(snap(v)) },
            valueRange = range.first.toFloat()..range.last.toFloat(),
            enabled = enabled,
            colors = SliderDefaults.colors(
                thumbColor = Color.White,
                activeTrackColor = ImpTokens.Accent,
                inactiveTrackColor = ImpTokens.TrackOff
            ),
            modifier = Modifier.weight(1f)
        )
        Text(shown, color = ImpTokens.TextSecondary, fontSize = 14.sp, modifier = Modifier.width(80.dp).padding(start = 8.dp))
    }
}
