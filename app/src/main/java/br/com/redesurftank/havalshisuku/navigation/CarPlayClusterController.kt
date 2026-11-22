package br.com.redesurftank.havalshisuku.navigation

import android.os.Handler
import android.os.Looper
import android.util.Log
import br.com.redesurftank.havalshisuku.diagnostics.ClusterPersistentEventLogger
import br.com.redesurftank.havalshisuku.experimental.CarPlayCleanMapCoordinator
import br.com.redesurftank.havalshisuku.managers.CarPlayBridgeBootstrapManager
import br.com.redesurftank.havalshisuku.managers.NavigationOwnership
import br.com.redesurftank.havalshisuku.managers.NavigationSource
import br.com.redesurftank.havalshisuku.navigation.CarPlayMapDemandPolicy.Action
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The CarPlay counterpart of AndroidAutoClusterController: owns the demand for the CarPlay map
 * on display 3, with the same rules ([CarPlayMapDemandPolicy]).
 *
 * The map is wanted while "Mapa no cluster" in the CarPlay card is on (it also arms the bridge at
 * boot), the theme asked for it (`window.Android.setCarPlayClusterMapEnabled(true)`), CarPlay is
 * linked (`app.carplay.session`), CarPlay is guiding, and no other source owns navigation
 * ([NavigationOwnership]: the first to share guidance wins). The display-level checks (slot, app on
 * D1/D3, safety UI, CarPlay on the main screen, Android Auto map gone) stay in
 * CarPlayClusterHostPolicy, evaluated by [CarPlayCleanMapCoordinator].
 */
object CarPlayClusterController {
    private const val TAG = "CarPlayClusterCtrl"
    /** Same as Android Auto: guidance drops for a moment while re-routing; keep the map meanwhile. */
    private const val NAVIGATION_HIDE_DEBOUNCE_MS = 5_000L

    private val main = Handler(Looper.getMainLooper())
    private val started = AtomicBoolean(false)
    private val clusterRequested = AtomicBoolean(false)
    // Main thread.
    private var shown = false
    private var sessionWasActive = false

    private val hideAfterDebounce = Runnable { reconcile("navigation_ended", debounceElapsed = true) }

    fun start() {
        if (!started.compareAndSet(false, true)) return
        CarPlayNavigationMonitor.addStateListener { main.post { reconcile("carplay_state") } }
        NavigationOwnership.addOwnerListener { main.post { reconcile("navigation_owner") } }
    }

    fun isClusterRequested(): Boolean = clusterRequested.get()

    /** Theme / projector. Like Android Auto, it does not persist across disconnects. */
    fun setClusterMapEnabled(enabled: Boolean, source: String) {
        Log.w(TAG, "setClusterMapEnabled enabled=$enabled source=$source")
        clusterRequested.set(enabled)
        main.post { reconcile("requested_by_$source") }
    }

    /** "Mapa no cluster" in the CarPlay card changed. */
    fun settingChanged() {
        main.post { reconcile("setting") }
    }

    private fun inputs() = CarPlayMapDemandPolicy.Inputs(
        settingOn = CarPlayBridgeBootstrapManager.isAutomaticEnabled(),
        requested = clusterRequested.get(),
        sessionActive = CarPlayNavigationMonitor.isSessionActive(),
        navigating = CarPlayNavigationMonitor.navigationActive,
        mayShowMap = NavigationOwnership.mayShowMap(NavigationSource.CARPLAY)
    )

    private fun reconcile(source: String, debounceElapsed: Boolean = false) {
        val sessionActive = CarPlayNavigationMonitor.isSessionActive()
        if (sessionWasActive && !sessionActive) clusterRequested.set(false) // a new link starts over
        sessionWasActive = sessionActive
        val current = inputs()
        when (CarPlayMapDemandPolicy.decide(current, shown)) {
            Action.SHOW -> {
                main.removeCallbacks(hideAfterDebounce)
                apply(true, source)
            }
            Action.KEEP -> if (shown) main.removeCallbacks(hideAfterDebounce)
            Action.HIDE_AFTER_DEBOUNCE -> if (debounceElapsed) {
                apply(false, source)
            } else {
                main.removeCallbacks(hideAfterDebounce)
                main.postDelayed(hideAfterDebounce, NAVIGATION_HIDE_DEBOUNCE_MS)
            }
            Action.HIDE_NOW -> {
                main.removeCallbacks(hideAfterDebounce)
                apply(false, source)
            }
        }
    }

    private fun apply(wanted: Boolean, source: String) {
        if (wanted == shown) return
        shown = wanted
        Log.w(TAG, "CarPlay map wanted=$wanted source=$source")
        ClusterPersistentEventLogger.log("carplay_cluster_map_wanted", mapOf("wanted" to wanted, "source" to source))
        CarPlayCleanMapCoordinator.setPersistentDemand(wanted, source)
    }
}
