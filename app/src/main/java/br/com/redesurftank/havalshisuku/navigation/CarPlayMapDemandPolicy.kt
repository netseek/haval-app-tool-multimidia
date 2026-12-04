package br.com.redesurftank.havalshisuku.navigation

/**
 * When the CarPlay map on display 3 is wanted: the same rules as Android Auto's map
 * (AndroidAutoClusterController.wantsOutput), with CarPlay's inputs. Pure.
 */
object CarPlayMapDemandPolicy {
    data class Inputs(
        /** "Mapa no cluster" in the CarPlay card. */
        val settingOn: Boolean,
        /** The theme asked (`setCarPlayClusterMapEnabled(true)`). */
        val requested: Boolean,
        /** `app.carplay.session` = active. */
        val sessionActive: Boolean,
        /** CarPlay is guiding. */
        val navigating: Boolean,
        /** No other source owns navigation (first to share wins). */
        val mayShowMap: Boolean,
        /** An app (or CarPlay itself) is on display 1 or 3: the map would draw over it. */
        val secondaryAppActive: Boolean = false
    )

    enum class Action { SHOW, KEEP, HIDE_AFTER_DEBOUNCE, HIDE_NOW }

    /**
     * Owner's rule (2026-12-04, same as Android Auto's route watchdog): a CarPlay route with the
     * map on the cluster switched on means the map on the cluster. When the theme has not answered
     * at all in this CarPlay session ([themeAnswered]) while CarPlay guides, Impulse asks for the
     * map itself. An explicit answer from the theme, yes or no, is respected.
     */
    fun shouldRequestForRoute(inputs: Inputs, themeAnswered: Boolean): Boolean = with(inputs) {
        settingOn && sessionActive && navigating && !requested && !themeAnswered
    }

    fun wanted(inputs: Inputs): Boolean = with(inputs) {
        settingOn && requested && sessionActive && navigating && mayShowMap && !secondaryAppActive
    }

    /**
     * [shown]: the map is currently wanted. A navigation gap alone (re-routing) hides only after
     * the debounce, like Android Auto; any other reason hides at once.
     */
    fun decide(inputs: Inputs, shown: Boolean): Action = when {
        wanted(inputs) -> if (shown) Action.KEEP else Action.SHOW
        !shown -> Action.KEEP
        inputs.copy(navigating = true).let(::wanted) -> Action.HIDE_AFTER_DEBOUNCE
        else -> Action.HIDE_NOW
    }
}
