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
    const val LARGE_HEIGHT_DP = 90

    /** Apps restored to display 0 get their overscan multiplied (20dp x 3 = the standard bar). */
    const val RESTORED_OVERSCAN_MULTIPLIER = 3

    /** The larger size only exists for the v2 bar; the classic bar is always the standard height. */
    @JvmStatic
    fun heightDp(barVersion: String?, barSize: String?): Int =
            if (barVersion == BottomBarState.BarVersion.NEW.key &&
                            barSize == BottomBarState.BarSize.LARGE.key
            ) {
                LARGE_HEIGHT_DP
            } else {
                STANDARD_HEIGHT_DP
            }

    /** The multiplier applies to the stored value only; the extra height is added once. */
    @JvmStatic
    fun effectiveOverscanDp(storedDp: Int, barHeightDp: Int, restored: Boolean = false): Int {
        val multiplier = if (restored) RESTORED_OVERSCAN_MULTIPLIER else 1
        return storedDp * multiplier + (barHeightDp - STANDARD_HEIGHT_DP)
    }

    /** For callers that run before the bar service has loaded [BottomBarState] (boot, settings). */
    @JvmStatic
    fun heightDpFromPrefs(prefs: SharedPreferences): Int =
            heightDp(
                    prefs.getString(SharedPreferencesKeys.BOTTOM_BAR_VERSION.key, null),
                    prefs.getString(SharedPreferencesKeys.BOTTOM_BAR_SIZE.key, null)
            )
}
