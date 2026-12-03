package br.com.redesurftank.havalshisuku.ui.components

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Timer
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import br.com.redesurftank.havalshisuku.R
import br.com.redesurftank.havalshisuku.models.BottomBarState.BarSize
import br.com.redesurftank.havalshisuku.models.BottomBarState.BarVersion
import br.com.redesurftank.havalshisuku.models.BottomBarState.SwipeUpAction
import br.com.redesurftank.havalshisuku.utils.BottomBarGeometry

/*
 * Configurações > barra inferior (owner, 2026-12-03): the card shows the current bar and a
 * "Configurar barra" button; the options live in [BottomBarConfigDialog], each with a picture of
 * what it does. The bars are real: res/drawable-nodpi/bar_preview_*.webp are the actual
 * BottomBarContent cropped to the bar (androidTest BottomBarConfigRenderTest.renderRealBarsForPreviews
 * regenerates them). Every change applies at once (prefs + BottomBarState), so the dialog has no
 * Salvar/Cancelar, only "Concluído".
 */

private val ScreenTop = Color(0xFF2B3954)
private val ScreenBottom = Color(0xFF1B2130)

private fun barPicture(version: BarVersion, size: String): Int = when {
    version == BarVersion.OLD -> R.drawable.bar_preview_classic
    size == BarSize.LARGE.key -> R.drawable.bar_preview_modern_large
    else -> R.drawable.bar_preview_modern
}

/** The card's summary row: the current bar, what is on, and the button that opens the dialog. */
@Composable
fun BottomBarConfigSummary(
    version: String,
    size: String,
    autoHide: Boolean,
    hideNavPane: Boolean,
    swipeUp: SwipeUpAction,
    onConfigure: () -> Unit
) {
    val barVersion = BarVersion.fromKey(version)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(ImpTokens.Ground)
            .border(1.dp, ImpTokens.TrackOff, RoundedCornerShape(12.dp))
            .clickable { onConfigure() }
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        BarOnScreen(barVersion, size, screenDp = 18)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    if (barVersion == BarVersion.NEW) "Barra ${versionLabel(barVersion)} · ${sizeLabel(size)}"
                    else "Barra ${versionLabel(barVersion)}",
                    color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold
                )
                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    SummaryLine("Deslizar para cima", swipeUp.label)
                    SummaryLine("Auto-ocultar", if (autoHide) "ligado" else "desligado")
                    SummaryLine("Painel lateral", if (hideNavPane) "oculto" else "visível")
                }
            }
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(24.dp))
                    .background(ImpTokens.Accent)
                    .clickable { onConfigure() }
                    .padding(horizontal = 18.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(Icons.Default.Tune, contentDescription = null, tint = ImpTokens.OnAccent, modifier = Modifier.size(20.dp))
                Text("Configurar barra", color = ImpTokens.OnAccent, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
private fun SummaryLine(label: String, value: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        Text("$label:", color = ImpTokens.TextSecondary, fontSize = 12.sp)
        Text(value, color = Color.White, fontSize = 12.sp)
    }
}

/**
 * The bar's options, each with a picture. Left: which bar and its size. Right: behaviour and the
 * swipe up. Picking "App específico" calls [onSwipeUpChange]; the caller opens its app picker.
 */
@Composable
fun BottomBarConfigDialog(
    version: String,
    size: String,
    autoHide: Boolean,
    hideNavPane: Boolean,
    swipeUpAction: String,
    swipeUpPackage: String,
    onVersionChange: (String) -> Unit,
    onSizeChange: (String) -> Unit,
    onAutoHideChange: (Boolean) -> Unit,
    onHideNavPaneChange: (Boolean) -> Unit,
    onSwipeUpChange: (SwipeUpAction) -> Unit,
    onDismiss: () -> Unit
) {
    val config = LocalConfiguration.current
    val barVersion = BarVersion.fromKey(version)
    val swipeUp = SwipeUpAction.effective(swipeUpAction, swipeUpPackage)
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            // The panel is 720 px high and the bar draws over its bottom: keep the dialog near 80%.
            modifier = Modifier
                .widthIn(max = (config.screenWidthDp * 0.9f).dp)
                .heightIn(max = (config.screenHeightDp * 0.8f).dp)
                .clip(RoundedCornerShape(16.dp))
                .background(ImpTokens.Container)
                .border(1.dp, ImpTokens.TrackOff, RoundedCornerShape(16.dp))
                .padding(horizontal = 20.dp, vertical = 16.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Barra inferior", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                    Text("Toque numa opção: ela vale na hora.", color = ImpTokens.TextSecondary, fontSize = 12.sp)
                }
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(20.dp))
                        .background(ImpTokens.Accent)
                        .clickable { onDismiss() }
                        .padding(horizontal = 22.dp, vertical = 10.dp)
                ) {
                    Text("Concluído", color = ImpTokens.OnAccent, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                }
            }
            Spacer(Modifier.height(12.dp))
            Row(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(20.dp)
            ) {
                // ── Left: which bar ──
                Column(modifier = Modifier.weight(1.1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    SectionTitle("Estilo da barra")
                    BarVersion.entries.forEach { option ->
                        StyleCard(
                            selected = option == barVersion,
                            title = versionLabel(option),
                            detail = option.description,
                            onClick = { onVersionChange(option.key) }
                        ) { BarOnScreen(option, if (option == BarVersion.NEW) size else BarSize.NORMAL.key, screenDp = 14) }
                    }
                    SectionTitle(if (barVersion == BarVersion.NEW) "Tamanho" else "Tamanho (só na barra Moderna)")
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        BarSize.entries.forEach { option ->
                            SizeCard(
                                option = option,
                                selected = option.key == size,
                                enabled = barVersion == BarVersion.NEW,
                                onClick = { onSizeChange(option.key) }
                            )
                        }
                    }
                }
                // ── Right: how it behaves ──
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    SectionTitle("Comportamento")
                    ToggleCard(
                        checked = autoHide,
                        title = "Auto-ocultar barra",
                        detail = "Esconde a barra após 30 s de inatividade.",
                        onCheckedChange = onAutoHideChange
                    ) {
                        MiniScreen(barVersion, size, barAlpha = if (autoHide) 0.25f else 1f) {
                            Row(
                                modifier = Modifier
                                    .align(Alignment.Center)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(Color.Black.copy(alpha = 0.55f))
                                    .padding(horizontal = 6.dp, vertical = 2.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Default.Timer, null, tint = Color.White, modifier = Modifier.size(12.dp))
                                Text(" 30 s", color = Color.White, fontSize = 10.sp)
                            }
                        }
                    }
                    ToggleCard(
                        checked = hideNavPane,
                        title = "Ocultar painel lateral",
                        detail = "Libera os 128 px da esquerda para a barra. Deslize da borda esquerda para trazê-lo; ele some de novo após 5 s.",
                        warning = "O botão home do carro fica nesse painel e sai junto.",
                        onCheckedChange = onHideNavPaneChange
                    ) {
                        MiniScreen(barVersion, size, navPane = if (hideNavPane) NavPane.HIDDEN else NavPane.SHOWN)
                    }
                    SectionTitle("Ao deslizar a barra para cima")
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(ImpTokens.Ground)
                            .border(1.dp, ImpTokens.TrackOff, RoundedCornerShape(12.dp))
                            .padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Box(Modifier.width(130.dp)) {
                            MiniScreen(barVersion, size) {
                                Icon(
                                    Icons.Default.KeyboardArrowUp,
                                    null,
                                    tint = ImpTokens.Accent,
                                    modifier = Modifier.align(Alignment.Center).size(30.dp)
                                )
                            }
                        }
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Abre: ${swipeUp.label}", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                            ServiceChoiceButtons(
                                selected = swipeUp,
                                customPackage = swipeUpPackage,
                                onSelect = onSwipeUpChange
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(text.uppercase(), color = ImpTokens.TextSecondary, fontSize = 12.sp, fontWeight = FontWeight.Bold, letterSpacing = 1.sp)
}

private fun cardBorder(selected: Boolean) = if (selected) ImpTokens.Accent else ImpTokens.TrackOff

/** A bar style: its real bar on top, name and description below. */
@Composable
private fun StyleCard(
    selected: Boolean,
    title: String,
    detail: String,
    onClick: () -> Unit,
    preview: @Composable () -> Unit
) {
    val shape = RoundedCornerShape(12.dp)
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(if (selected) ImpTokens.Accent.copy(alpha = 0.12f) else ImpTokens.Ground)
            .border(if (selected) 2.dp else 1.dp, cardBorder(selected), shape)
            .clickable { onClick() }
            .padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        preview()
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(title, color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            Text(detail, color = ImpTokens.TextSecondary, fontSize = 11.sp, lineHeight = 14.sp, modifier = Modifier.weight(1f))
            if (selected) Icon(Icons.Default.CheckCircle, null, tint = ImpTokens.Accent, modifier = Modifier.size(22.dp))
        }
    }
}

/**
 * A size: the left half of the Moderna bar, zoomed to the same scale on both cards, so the
 * heights compare at a glance. The height comes from [BottomBarGeometry], the bar's own source.
 */
@Composable
private fun RowScope.SizeCard(option: BarSize, selected: Boolean, enabled: Boolean, onClick: () -> Unit) {
    val shape = RoundedCornerShape(12.dp)
    val on = selected && enabled
    val heightPx = BottomBarGeometry.heightDp(BarVersion.NEW.key, option.key)
    val tallest = BarSize.entries.maxOf { BottomBarGeometry.heightDp(BarVersion.NEW.key, it.key) }
    Column(
        modifier = Modifier
            .weight(1f)
            .alpha(if (enabled) 1f else 0.4f)
            .clip(shape)
            .background(if (on) ImpTokens.Accent.copy(alpha = 0.12f) else ImpTokens.Ground)
            .border(if (on) 2.dp else 1.dp, cardBorder(on), shape)
            .clickable(enabled = enabled) { onClick() }
            .padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        // Window onto the bar's left half (960 of 1920 px), as tall as the tallest bar.
        BoxWithConstraints(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(960f / (tallest + 14))
                .clip(RoundedCornerShape(6.dp))
                .background(Brush.verticalGradient(listOf(ScreenTop, ScreenBottom)))
        ) {
            val imageWidth = maxWidth * 2
            Image(
                painter = painterResource(barPicture(BarVersion.NEW, option.key)),
                contentDescription = null,
                contentScale = ContentScale.FillBounds,
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .wrapContentWidth(Alignment.Start, unbounded = true)
                    .width(imageWidth)
                    .height(imageWidth * (heightPx / 1920f))
            )
            Text(
                "$heightPx px",
                color = Color.White,
                fontSize = 10.sp,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(4.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .background(Color.Black.copy(alpha = 0.55f))
                    .padding(horizontal = 5.dp, vertical = 1.dp)
            )
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(option.label, color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            if (on) Icon(Icons.Default.CheckCircle, null, tint = ImpTokens.Accent, modifier = Modifier.size(20.dp))
        }
        Text(option.description, color = ImpTokens.TextSecondary, fontSize = 11.sp, lineHeight = 14.sp)
    }
}

@Composable
private fun ToggleCard(
    checked: Boolean,
    title: String,
    detail: String,
    onCheckedChange: (Boolean) -> Unit,
    warning: String? = null,
    preview: @Composable () -> Unit
) {
    val shape = RoundedCornerShape(12.dp)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(ImpTokens.Ground)
            .border(1.dp, cardBorder(checked), shape)
            .clickable { onCheckedChange(!checked) }
            .padding(10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Box(modifier = Modifier.width(130.dp)) { preview() }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(title, color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            Text(detail, color = ImpTokens.TextSecondary, fontSize = 11.sp, lineHeight = 14.sp)
            if (warning != null) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Icon(Icons.Default.Warning, null, tint = ImpTokens.Attention, modifier = Modifier.size(12.dp))
                    Text(warning, color = ImpTokens.Attention, fontSize = 11.sp, lineHeight = 14.sp)
                }
            }
        }
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = Color.White,
                checkedTrackColor = ImpTokens.Accent,
                uncheckedThumbColor = ImpTokens.ThumbOff,
                uncheckedTrackColor = ImpTokens.TrackOff,
                uncheckedBorderColor = Color.Transparent
            )
        )
    }
}

/** The real bar at full width with a strip of "screen" above it, so it reads as the bottom edge. */
@Composable
private fun BarOnScreen(version: BarVersion, size: String, screenDp: Int) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(6.dp))
            .background(Brush.verticalGradient(listOf(ScreenTop, ScreenBottom)))
    ) {
        Spacer(Modifier.height(screenDp.dp))
        Image(
            painter = painterResource(barPicture(version, size)),
            contentDescription = null,
            contentScale = ContentScale.FillWidth,
            modifier = Modifier.fillMaxWidth()
        )
    }
}

private enum class NavPane { NONE, SHOWN, HIDDEN }

/**
 * The whole main screen (1920x720) drawn small, with the real bar at the bottom. [navPane] draws the
 * OEM left pane (128 px): solid when shown, an amber outline when hidden.
 */
@Composable
private fun MiniScreen(
    version: BarVersion,
    size: String,
    barAlpha: Float = 1f,
    navPane: NavPane = NavPane.NONE,
    overlay: @Composable BoxScope.() -> Unit = {}
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .aspectRatio(1920f / 720f)
            .clip(RoundedCornerShape(6.dp))
            .background(Brush.verticalGradient(listOf(ScreenTop, ScreenBottom)))
            .border(1.dp, Color(0xFF2E3647), RoundedCornerShape(6.dp))
    ) {
        Image(
            painter = painterResource(barPicture(version, size)),
            contentDescription = null,
            contentScale = ContentScale.FillWidth,
            modifier = Modifier.align(Alignment.BottomCenter).fillMaxWidth().alpha(barAlpha)
        )
        if (navPane != NavPane.NONE) {
            val hidden = navPane == NavPane.HIDDEN
            Box(
                modifier = Modifier
                    .fillMaxHeight()
                    .fillMaxWidth(128f / 1920f * 2.5f) // drawn wider than scale, so it shows
                    .background(if (hidden) Color.Transparent else Color(0xFF0E1118))
                    .border(1.dp, if (hidden) ImpTokens.Attention else Color.Transparent)
            ) {
                Column(
                    modifier = Modifier.fillMaxSize().padding(vertical = 4.dp),
                    verticalArrangement = Arrangement.SpaceEvenly,
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    repeat(4) {
                        Box(
                            Modifier.size(4.dp).clip(CircleShape)
                                .background(if (hidden) ImpTokens.Attention.copy(alpha = 0.6f) else ImpTokens.TextSecondary)
                        )
                    }
                }
            }
        }
        overlay()
    }
}

private fun versionLabel(version: BarVersion): String =
    if (version == BarVersion.NEW) "Moderna" else "Clássica"

private fun sizeLabel(size: String): String =
    BarSize.entries.firstOrNull { it.key == size }?.label ?: BarSize.NORMAL.label
