package br.com.redesurftank.havalshisuku.utils

import android.content.SharedPreferences
import br.com.redesurftank.havalshisuku.models.BottomBarState
import br.com.redesurftank.havalshisuku.models.SharedPreferencesKeys

/**
 * Height of the bottom bar and the app overscan that goes with it, in dp.
 *
 * Stored overscan values (global default and per-app overrides) always refer to the standard 60dp
 * bar. A taller bar adds the difference on top, so the strip of an app that the bar covers stays the
 * same and saved values never need a migration.
 */
object BottomBarGeometry {
    const val STANDARD_HEIGHT_DP = 60
    /** Owner's pick after the 2026-12-02 renders (70/75/80/90): 90 looked too big, then 80 and 75 too. */
    const val LARGE_HEIGHT_DP = 70

    /** Height the large-bar sizes in largeV2Metrics were drawn for; lower heights blend towards 60. */
    const val LARGE_METRICS_REFERENCE_HEIGHT_DP = 90

    /** Height used for the large size; only the offline renders change it, to compare candidates. */
    @JvmStatic
    @Volatile
    var largeHeightDp: Int = LARGE_HEIGHT_DP

    /** Apps restored to display 0 get their overscan multiplied (20dp x 3 = the standard bar). */
    const val RESTORED_OVERSCAN_MULTIPLIER = 3

    /** The larger size only exists for the v2 bar; the classic bar is always the standard height. */
    @JvmStatic
    fun heightDp(barVersion: String?, barSize: String?): Int =
            if (barVersion == BottomBarState.BarVersion.NEW.key &&
                            barSize == BottomBarState.BarSize.LARGE.key
            ) {
                largeHeightDp
            } else {
                STANDARD_HEIGHT_DP
            }

    /** The multiplier applies to the stored value only; the extra height is added once. */
    @JvmStatic
    fun effectiveOverscanDp(storedDp: Int, barHeightDp: Int, restored: Boolean = false): Int {
        val multiplier = if (restored) RESTORED_OVERSCAN_MULTIPLIER else 1
        return storedDp * multiplier + (barHeightDp - STANDARD_HEIGHT_DP)
    }

    /** Tallest strip at the bottom of display 0 that still reads as "full screen, cut for the bar". */
    const val MAX_FITTED_STRIP_PX = 160

    /**
     * Bottom edge of an app window on display 0: the bar's top edge, or the display's end without it.
     * [adjustPx] is the user's correction for one app, 1 to 1 in pixels: positive ends it higher.
     */
    @JvmStatic
    fun fittedBottomPx(displayHeightPx: Int, barHeightPx: Int, adjustPx: Int = 0): Int =
            if (barHeightPx in 1..MAX_FITTED_STRIP_PX) {
                displayHeightPx - (barHeightPx + adjustPx).coerceIn(0, MAX_FITTED_STRIP_PX)
            } else {
                displayHeightPx
            }

    /** Size of an app's window on display 0, from the top left corner. */
    data class Fit(val width: Int, val bottom: Int)

    /**
     * Factory screens that open as a sheet with a size of their own. In a resized window Android puts
     * the sheet 64 px further right and 30 px lower than the window's edges, so the window is made
     * that much smaller. Measured on the car, 2026-12-22: the sheet then ends at the display's right
     * edge and at the bar.
     */
    private val FACTORY_SHEETS =
            setOf("com.beantechs.settings", "com.beantechs.vehiclecenter", "com.beantechs.energyassistant")
    private const val SHEET_RIGHT_PX = 64
    private const val SHEET_BOTTOM_PX = 30

    /**
     * The factory app list drops the names under its icons in a window shorter than this (car,
     * 2026-12-22). What it loses behind the bar is empty space and part of the page dots.
     */
    private const val APP_LIST_PACKAGE = "com.beantechs.applist"
    private const val APP_LIST_MIN_BOTTOM_PX = 690

    /**
     * Window of [packageName] so that what it shows ends at the bar. [adjustPx] is the user's
     * correction on top of what the app needs, so 0 is the recommended size for every app.
     */
    @JvmStatic
    fun fitFor(
            packageName: String,
            displayWidthPx: Int,
            displayHeightPx: Int,
            barHeightPx: Int,
            adjustPx: Int = 0
    ): Fit {
        val bottom = fittedBottomPx(displayHeightPx, barHeightPx, adjustPx)
        return when {
            packageName in FACTORY_SHEETS -> Fit(displayWidthPx - SHEET_RIGHT_PX, bottom - SHEET_BOTTOM_PX)
            packageName == APP_LIST_PACKAGE && barHeightPx > 0 -> {
                val standard = fittedBottomPx(displayHeightPx, barHeightPx)
                val extra = (APP_LIST_MIN_BOTTOM_PX - standard).coerceAtLeast(0)
                Fit(displayWidthPx, (bottom + extra).coerceAtMost(displayHeightPx))
            }
            else -> Fit(displayWidthPx, bottom)
        }
    }

    /** Corrections that still change something: from under the whole bar to the tallest strip. */
    @JvmStatic
    fun adjustRangePx(barHeightPx: Int): IntRange = -barHeightPx..(MAX_FITTED_STRIP_PX - barHeightPx)

    /** Key of the correction inside a package's entry of the saved per-app bar settings. */
    const val ADJUST_KEY = "heightAdjust"

    /**
     * System overscan for display 0. Android applies it once, twice or three times depending on the
     * app and on what ran before (car, 2026-12-21), so apps are fitted by resizing their window
     * instead and overscan stays 0. Two exceptions: the keyboard is a window of its own that only
     * overscan moves above the bar, and CarPlay / Android Auto keep the value they always had.
     */
    @JvmStatic
    fun overscanPx(
            barVisible: Boolean,
            screenOn: Boolean,
            projectionOverscanPx: Int?,
            keyboardVisible: Boolean,
            barHeightPx: Int
    ): Int =
            when {
                !barVisible || !screenOn -> 0
                projectionOverscanPx != null -> projectionOverscanPx
                keyboardVisible -> barHeightPx
                else -> 0
            }

    private val STACK_LINE =
            Regex("""Stack id=(\d+) bounds=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\] displayId=(\d+)""")
    private val TASK_LINE = Regex("""taskId=\d+:\s*([a-zA-Z0-9._]+)/""")

    /** Full width, or the narrower width [fitFor] gives the factory sheets. */
    private fun isAppWidth(v: List<Int>, displayWidth: Int) =
            v[1] == 0 && v[2] == 0 && (v[3] == displayWidth || v[3] == displayWidth - SHEET_RIGHT_PX)

    /**
     * Display 0 stacks from `am stack list` whose window is full width but does not have the size
     * [fitFor] gives, as stack id to size. Popups and windows the user sized (any other rectangle) are
     * left alone, and so is a stack holding a package for which [fitFor] gives null. Without the bar a
     * window at the full display is right for every app, so one that was never resized stays so.
     */
    @JvmStatic
    fun stacksToFit(
            stackList: String,
            displayWidth: Int,
            displayHeight: Int,
            fitFor: (String) -> Fit?
    ): Map<Int, Fit> {
        val packages = linkedMapOf<Int, MutableSet<String>>()
        val sizes = mutableMapOf<Int, Fit>()
        var current: Int? = null
        for (line in stackList.lineSequence()) {
            val stack = STACK_LINE.find(line)
            if (stack != null) {
                val v = stack.groupValues.drop(1).map { it.toInt() }
                val fitted = v[4] in (displayHeight - MAX_FITTED_STRIP_PX - SHEET_BOTTOM_PX)..displayHeight
                sizes[v[0]] = Fit(v[3], v[4])
                current = v[0].takeIf { v[5] == 0 && isAppWidth(v, displayWidth) && fitted }
                continue
            }
            if (line.contains("Stack id=")) {
                current = null
                continue
            }
            val id = current ?: continue
            TASK_LINE.find(line)?.let { packages.getOrPut(id) { mutableSetOf() }.add(it.groupValues[1]) }
        }
        val targets = linkedMapOf<Int, Fit>()
        val fullDisplay = Fit(displayWidth, displayHeight)
        for ((id, names) in packages) {
            val wanted = names.map(fitFor)
            val target = wanted.first() // the task in front
            if (target == null || null in wanted || target == sizes[id]) continue
            val barHidden = target.bottom + (displayWidth - target.width).coerceAtMost(SHEET_BOTTOM_PX) == displayHeight
            if (barHidden && sizes[id] == fullDisplay) continue
            targets[id] = target
        }
        return targets
    }

    /** An app screen on display 0: its stack, its package and the activity on top. */
    data class FrontScreen(val stackId: Int, val packageName: String, val activity: String)

    private val TOP_ACTIVITY = Regex("""topActivity=ComponentInfo\{([^}]+)\}""")

    /**
     * The visible full-width stack in front on display 0, or null when there is none. Popups and picture-in-picture videos float over it and are passed
     * over. `am stack list` goes from front to back.
     */
    @JvmStatic
    fun frontScreen(stackList: String, displayWidth: Int): FrontScreen? {
        var stack: List<Int>? = null
        for (line in stackList.lineSequence()) {
            if (line.contains("Stack id=")) {
                stack = STACK_LINE.find(line)?.groupValues?.drop(1)?.map { it.toInt() }
                continue
            }
            val v = stack?.takeIf { it[5] == 0 } ?: continue
            val task = TASK_LINE.find(line) ?: continue
            if (!line.contains("visible=true")) continue
            if (!isAppWidth(v, displayWidth)) continue
            val packageName = task.groupValues[1]
            return FrontScreen(v[0], packageName, TOP_ACTIVITY.find(line)?.groupValues?.get(1) ?: packageName)
        }
        return null
    }

    /** For callers that run before the bar service has loaded [BottomBarState] (boot, settings). */
    @JvmStatic
    fun heightDpFromPrefs(prefs: SharedPreferences): Int =
            heightDp(
                    prefs.getString(SharedPreferencesKeys.BOTTOM_BAR_VERSION.key, null),
                    prefs.getString(SharedPreferencesKeys.BOTTOM_BAR_SIZE.key, null)
            )
}
