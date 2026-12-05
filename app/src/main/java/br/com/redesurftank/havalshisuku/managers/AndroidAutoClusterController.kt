package br.com.redesurftank.havalshisuku.managers

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.Surface
import br.com.redesurftank.App
import br.com.redesurftank.havalshisuku.api.AaClusterProtocol
import br.com.redesurftank.havalshisuku.diagnostics.ClusterPersistentEventLogger
import br.com.redesurftank.havalshisuku.models.CarConstants
import br.com.redesurftank.havalshisuku.projectors.AaClusterVideoHost
import br.com.redesurftank.havalshisuku.streams.ImpulseStreams
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Owns AA telemetry and demand for the independent D3 CLUSTER output.
 * The exact-profile Service registers CLUSTER before discovery with automatic
 * projection disabled. Readiness means a current authenticated rendered frame,
 * never a mounted APK, a local focus callback or merely an allocated Surface.
 */
object AndroidAutoClusterController {
    private const val TAG = "AaClusterCtrl"
    /** Guidance can drop for a moment while re-routing; don't tear the map down for that. */
    private const val NAVIGATION_HIDE_DEBOUNCE_MS = 5_000L

    private val sessionDebouncer = AndroidAutoSessionTelemetry.Debouncer()
    private val started = AtomicBoolean(false)
    private val clusterRequested = AtomicBoolean(false)
    private val navigationActive = AtomicBoolean(false)
    private val lastNavigationActiveAtMs = AtomicLong(0L)
    private val sessionStopSuppressed = AtomicBoolean(false)
    /** An app sent to D1/D3 gets the cluster; the map steps aside until it leaves. */
    private val secondaryAppActive = AtomicBoolean(false)
    private val demandEpoch = AtomicLong()
    private val surfaceAttached = AtomicBoolean(false)
    private var deliveredGeneration = -1L // main-thread Surface lifecycle token
    private var deliveredDemandEpoch = -1L
    private var liveSinceMs = 0L
    private var recoveryInFlight = false
    private var recoveryDemandEpoch = -1L
    private var decoderFailurePending = false
    private var recoveryCount = 0
    private var lastRecoveryAtMs = 0L
    private var notLiveSinceMs = 0L
    /** When the request made by an in-flight recovery failed (0 = it has not). */
    private var recoveryFailedAtMs = 0L
    private var lastNotLiveKickAtMs = 0L
    private val mainHandler = Handler(Looper.getMainLooper())
    private val client by lazy {
        AndroidAutoClusterClient(App.getContext()) { state, reason ->
            // Frames reach the decoder's output (the D3 view, or with the GPU tee its input).
            val streaming = state == AaClusterProtocol.LIVE && streamWanted() &&
                AaClusterVideoHost.peekSurface()?.isValid == true
            // ...and D3 is what wants them. Unchanged meaning for everything D3-side.
            val live = streaming && wantsOutput()
            val wasLive = surfaceAttached.getAndSet(live)
            decoderFailurePending = AndroidAutoClusterStreamHealth.nextDecoderFailurePending(
                decoderFailurePending, state, reason, wasLive
            )
            if (AndroidAutoClusterStreamHealth.shouldCancelRecovery(state, reason)) {
                recoveryInFlight = false
                recoveryDemandEpoch = -1L
            }
            if (recoveryInFlight && state == AaClusterProtocol.FAILED && recoveryFailedAtMs == 0L) {
                recoveryFailedAtMs = SystemClock.elapsedRealtime()
            }
            if (live) {
                if (!wasLive) liveSinceMs = SystemClock.elapsedRealtime()
                recoveryInFlight = false
                recoveryDemandEpoch = -1L
                recoveryFailedAtMs = 0L
            } else {
                liveSinceMs = 0L
            }
            AaClusterVideoHost.setLive(live)
            notifyHostProjectionFlag(live)
            ImpulseStreams.onMapStreaming(streaming, mapAvailable())
            Log.w(TAG, "CLUSTER state=$state live=$live streaming=$streaming reason=$reason")
            ClusterPersistentEventLogger.log(
                "aa_cluster_stream_state",
                mapOf(
                    "state" to state,
                    "live" to live,
                    "streaming" to streaming,
                    "reason" to reason,
                    "requested" to wantsOutput(),
                    "surface_attached" to surfaceAttached.get(),
                    "recovery_in_flight" to recoveryInFlight,
                    "recovery_count" to recoveryCount
                )
            )
        }
    }
    private val sessionPollRunnable = object : Runnable {
        override fun run() {
            val status = DisplayAppLauncher.readAndroidAutoLinkStatusIfAlreadyBound("AA_SESSION_POLL")
            val dcmEvidenceRecent =
                DisplayAppLauncher.hasRecentAndroidAutoDcmProjectionActiveEvidenceForSession()
            val next = AndroidAutoSessionTelemetry.statusForPoll(
                linkStatus = status,
                dcmEvidenceRecent = dcmEvidenceRecent,
                sessionActive = isSessionActive()
            )
            if (next != null) {
                onLinkStatus(next, availabilityObserved = status != null || dcmEvidenceRecent)
            }
            checkClusterStreamHealth()
            mainHandler.postDelayed(this, 1_500L)
        }
    }

    @Volatile
    private var lastSessionValue: String = AndroidAutoTelemetryKeys.SESSION_STOPPED

    fun start() {
        if (!started.compareAndSet(false, true)) return
        Log.i(TAG, "Starting Android Auto cluster session monitor")
        publishSession(AndroidAutoTelemetryKeys.SESSION_STOPPED, force = true)
        NavigationOwnership.publishInactiveAtStart()
        // The map follows whoever shares navigation first; re-check when that changes.
        NavigationOwnership.addOwnerListener { attachIfSessionAllows("navigation_owner") }
        mainHandler.removeCallbacks(sessionPollRunnable)
        mainHandler.post(sessionPollRunnable)
    }

    fun onLinkStatus(
        status: Int?,
        nowMs: Long = SystemClock.elapsedRealtime(),
        availabilityObserved: Boolean = status != null
    ) {
        val navigationEvidenceRecent =
            AndroidAutoSessionTelemetry.hasRecentNavigationEvidence(
                lastActiveAtMs = lastNavigationActiveAtMs.get(),
                nowMs = nowMs
            )
        val effectiveStatus = AndroidAutoSessionTelemetry.statusWithNavigationEvidence(
            linkStatus = status,
            navigationEvidenceRecent = navigationEvidenceRecent
        )
        if (effectiveStatus != status && sessionStopSuppressed.compareAndSet(false, true)) {
            val navigationAgeMs = nowMs - lastNavigationActiveAtMs.get()
            Log.w(
                TAG,
                "Ignoring transient AA stopped status while navigation evidence is fresh " +
                    "status=$status navigationAgeMs=$navigationAgeMs"
            )
            ClusterPersistentEventLogger.log(
                "aa_cluster_session_stop_suppressed",
                mapOf("link_status" to status, "navigation_age_ms" to navigationAgeMs)
            )
        } else if (effectiveStatus == status) {
            sessionStopSuppressed.set(false)
        }
        val published = sessionDebouncer.onStatus(effectiveStatus, nowMs) ?: return
        publishSession(published, force = false)
    }

    fun currentSessionValue(): String = lastSessionValue

    fun isSessionActive(): Boolean {
        return lastSessionValue == AndroidAutoTelemetryKeys.SESSION_ACTIVE
    }

    fun isClusterRequested(): Boolean = clusterRequested.get()

    /** Read-only: Maps on Android Auto is guiding. Other features may read it; AA never calls out. */
    fun isNavigationActive(): Boolean = navigationActive.get()

    /**
     * The map shows only while the user's setting is on ([navigationShownOnTheme]), the theme
     * asked for it, AA is linked, Maps is guiding and no app is on D1/D3. The map is drawn inside D3's Presentation, above anything on D1/D3, so it
     * would otherwise cover the app. It also yields while another source owns navigation
     * ([NavigationOwnership]: the first to share guidance wins).
     */
    private fun wantsOutput(): Boolean = AaClusterDemandPolicy.wanted(
        AaClusterDemandPolicy.Inputs(
            settingOn = navigationShownOnTheme(),
            requested = clusterRequested.get(),
            sessionActive = isSessionActive(),
            navigating = navigationActive.get(),
            secondaryAppActive = secondaryAppActive.get()
        )
    ) && NavigationOwnership.mayShowMap(NavigationSource.ANDROID_AUTO) && !selfUpdateHold.get()

    private val selfUpdateHold = java.util.concurrent.atomic.AtomicBoolean(false)
    /** The theme (or an API client) said yes or no to the map in this AA session. */
    private val clusterAnswered = java.util.concurrent.atomic.AtomicBoolean(false)
    private var routeUnrequestedSinceMs = 0L
    private var lastBlockedLogAtMs = 0L

    /**
     * Owner's rule (2026-11-27): a projected route with the map on the cluster enabled means the map
     * on the cluster. "Enabled" is the Android Auto cluster Service being mounted
     * ([AndroidAutoPatchManager.isClusterServiceEnabled]) and the single cluster navigation switch
     * in Telas ([navigationShownOnTheme], CLUSTER_SHOW_NAVIGATION, v10). Field: a drive where the theme never asked for it left the map off the whole trip
     * (and the watchdog only acts on a requested map). When the theme has not answered at all in
     * this session and a route has been active for [ROUTE_UNANSWERED_REQUEST_MS], Impulse asks for
     * the map itself. An explicit "no" from the theme is respected. Also logs, once a minute, which
     * condition keeps the map off while a route is active.
     */
    private fun requestForActiveRouteIfUnanswered(nowMs: Long) {
        if (!navigationActive.get()) {
            routeUnrequestedSinceMs = 0L
            return
        }
        if (nowMs - lastBlockedLogAtMs >= 60_000L) {
            lastBlockedLogAtMs = nowMs
            ClusterPersistentEventLogger.log("aa_cluster_route_without_map", mapOf(
                "requested" to clusterRequested.get(), "answered" to clusterAnswered.get(),
                "session" to isSessionActive(), "secondary_app" to secondaryAppActive.get(),
                "update_hold" to selfUpdateHold.get(),
                "map_enabled" to AndroidAutoPatchManager.isClusterServiceEnabled(),
                "nav_switch" to navigationShownOnTheme(),
                "owner" to NavigationOwnership.owner()?.name))
        }
        if (clusterRequested.get() || clusterAnswered.get() || !isSessionActive()
            || !AndroidAutoPatchManager.isClusterServiceEnabled() || !navigationShownOnTheme()) {
            routeUnrequestedSinceMs = 0L
            return
        }
        if (routeUnrequestedSinceMs <= 0L) routeUnrequestedSinceMs = nowMs
        if (nowMs - routeUnrequestedSinceMs < ROUTE_UNANSWERED_REQUEST_MS) return
        routeUnrequestedSinceMs = 0L
        ClusterPersistentEventLogger.log("aa_cluster_route_request", emptyMap<String, Any?>())
        setClusterMapEnabled(true, "route_watchdog")
    }

    private const val ROUTE_UNANSWERED_REQUEST_MS = 10_000L
    private val selfUpdateHoldExpired = Runnable {
        if (selfUpdateHold.getAndSet(false)) {
            ClusterPersistentEventLogger.log("aa_cluster_self_update_hold_expired", emptyMap<String, Any?>())
            demandEpoch.incrementAndGet()
            reconcileOutput("self_update_hold_expired")
        }
    }

    /**
     * Before Impulse installs its own update: hand the cluster map back cleanly and wait for the
     * Android Auto side to confirm the codec released. When the update kills Impulse with the map
     * live, the AA codec errors with its Surface and its slot stays stuck until AA restarts (field
     * 2026-11-24). If the install does not happen, the map comes back after [SELF_UPDATE_HOLD_MS].
     * Call off the main thread. Returns true when nothing is left owned by the Service.
     */
    fun holdForSelfUpdate(maxWaitMs: Long = 4_000L): Boolean {
        selfUpdateHold.set(true)
        demandEpoch.incrementAndGet()
        mainHandler.post { reconcileOutput("self_update_hold") }
        mainHandler.removeCallbacks(selfUpdateHoldExpired)
        mainHandler.postDelayed(selfUpdateHoldExpired, SELF_UPDATE_HOLD_MS)
        val started = SystemClock.elapsedRealtime()
        while (SystemClock.elapsedRealtime() - started < maxWaitMs) {
            if (!client.hasRemoteOutput()) {
                ClusterPersistentEventLogger.log("aa_cluster_self_update_released",
                    mapOf("wait_ms" to (SystemClock.elapsedRealtime() - started)))
                return true
            }
            try { Thread.sleep(100L) } catch (e: InterruptedException) { Thread.currentThread().interrupt(); break }
        }
        ClusterPersistentEventLogger.log("aa_cluster_self_update_release_timeout", mapOf("wait_ms" to maxWaitMs))
        return false
    }

    private const val SELF_UPDATE_HOLD_MS = 180_000L

    fun isSurfaceAttached(): Boolean = surfaceAttached.get()

    /** GPU tee on: the stream can feed Impulse hub subscribers, not only D3. */
    private fun teeActive(): Boolean = AaClusterVideoHost.isTeeMode()

    /**
     * AA could send the map right now: linked and guiding (or just linked, with
     * [ImpulseStreams.mapWithoutRoute]), and the tee can hand it out - and AA owns
     * navigation. The first source to share navigation owns every navigation output, so while
     * another source guides, no AA map shows anywhere, hub widgets included. (mayShowMap is true when
     * nobody is guiding.) Owner changes re-run reconcileOutput via the listener in start(), which
     * republishes this.
     */
    private fun mapAvailable(): Boolean = teeActive() && isSessionActive() &&
        (navigationActive.get() || ImpulseStreams.mapWithoutRoute()) &&
        NavigationOwnership.mayShowMap(NavigationSource.ANDROID_AUTO)

    /**
     * The CLUSTER stream is wanted: D3 shows it ([wantsOutput]), or a hub widget does. A widget
     * does not need the cluster theme to ask, nor D1/D3 to be free - D3 stays hidden for it.
     */
    private fun streamWanted(): Boolean = wantsOutput() || (mapAvailable() && ImpulseStreams.mapDemand())

    /** ImpulseStreams: the first map subscriber arrived, or the last one left. Any thread. */
    fun onMapDemandChanged() {
        attachIfSessionAllows("hub_map_demand")
    }

    /**
     * Theme / external command. Does not persist across disconnects: a new
     * session starts over and the theme must ask again.
     */
    fun setClusterMapEnabled(enabled: Boolean, source: String) {
        Log.w(TAG, "setClusterMapEnabled enabled=$enabled source=$source session=$lastSessionValue")
        if (source == "theme" || source.startsWith("receiver")) clusterAnswered.set(true)
        if (clusterRequested.getAndSet(enabled) != enabled) demandEpoch.incrementAndGet()
        if (!enabled) {
            detachSurface("disabled_by_$source")
            return
        }
        if (!isSessionActive()) {
            Log.i(TAG, "CLUSTER map requested with no AA session; will attach after session=active")
            return
        }
        attachIfSessionAllows(source)
    }

    /** D3 projector: whether any app is on D1 or D3 right now. Any thread. */
    fun setSecondaryDisplayAppActive(active: Boolean, source: String) {
        if (secondaryAppActive.getAndSet(active) == active) return
        Log.w(TAG, "CLUSTER secondary-display app active=$active source=$source")
        attachIfSessionAllows(if (active) "secondary_app_arrived" else "secondary_app_left")
    }

    fun onNavigationUpdate(update: AndroidAutoNavigationTelemetry.Directions, nowMs: Long = SystemClock.elapsedRealtime()) {
        onNavigationActive(update.active, nowMs)
        // HUD and theme key, throttled as before; ignored while another source owns navigation.
        NavigationOwnership.offer(NavigationSource.ANDROID_AUTO, update, nowMs)
    }

    fun snapshotDirectionsJson(): String = NavigationOwnership.lastDirectionsJson()

    /**
     * The user's setting for navigation on the cluster ([SharedPreferencesKeys.CLUSTER_SHOW_NAVIGATION]):
     * the theme's turn-by-turn and the map on D3, together.
     */
    fun navigationShownOnTheme(): Boolean =
        br.com.redesurftank.App.getDeviceProtectedContext()
            .getSharedPreferences("haval_prefs", android.content.Context.MODE_PRIVATE)
            .getBoolean(br.com.redesurftank.havalshisuku.models.SharedPreferencesKeys.CLUSTER_SHOW_NAVIGATION.key, true)

    /** "No navigation", as a theme sees it while [navigationShownOnTheme] is off. */
    val INACTIVE_DIRECTIONS_JSON: String by lazy { AndroidAutoNavigationTelemetry.inactive().toJson() }

    /** The user's setting changed: the turn-by-turn and the map on D3 follow at once, mid-route too. */
    fun onNavigationSettingChanged() {
        republishDirections()
        demandEpoch.incrementAndGet()
        attachIfSessionAllows("user_setting")
    }

    private fun republishDirections() {
        ServiceManager.getInstance().dispatchTelemetryOnly(AndroidAutoTelemetryKeys.DIRECTIONS, snapshotDirectionsJson())
    }

    fun peekSurface(): Surface? = AaClusterVideoHost.peekSurface()

    private val navigationEndedRunnable = Runnable {
        if (navigationActive.getAndSet(false)) {
            Log.w(TAG, "CLUSTER navigation ended; hiding map")
            ClusterServiceStartLatch.release(ClusterServiceStartLatch.ANDROID_AUTO)
            attachIfSessionAllows("navigation_ended")
        }
    }

    private fun onNavigationActive(active: Boolean, nowMs: Long) {
        if (active) {
            lastNavigationActiveAtMs.set(nowMs)
            mainHandler.removeCallbacks(navigationEndedRunnable)
            if (!navigationActive.getAndSet(true)) {
                Log.w(TAG, "CLUSTER navigation started")
                // A new trip is a fresh demand: forget an old failed request and the spent budget,
                // so the map is requested again instead of staying blank until a reboot.
                if (!surfaceAttached.get()) {
                    demandEpoch.incrementAndGet()
                    recoveryCount = 0
                    lastRecoveryAtMs = 0L
                    recoveryInFlight = false
                    recoveryDemandEpoch = -1L
                }
                ImpulseStreams.onMapAvailability(mapAvailable())
                if (clusterRequested.get() || ImpulseStreams.mapDemand()) attachIfSessionAllows("navigation_started")
            }
            if (AndroidAutoSessionTelemetry.shouldReviveSessionFromNavigation(
                    navigationActive = true,
                    sessionActive = isSessionActive()
                )
            ) {
                // Guidance only comes from a linked phone. The fresh evidence just recorded
                // makes onLinkStatus publish active; main thread, like the session poll.
                mainHandler.post {
                    if (!isSessionActive()) onLinkStatus(null)
                }
            }
        } else if (navigationActive.get()) {
            mainHandler.removeCallbacks(navigationEndedRunnable)
            mainHandler.postDelayed(navigationEndedRunnable, NAVIGATION_HIDE_DEBOUNCE_MS)
        }
    }

    private fun publishSession(value: String, force: Boolean) {
        if (!force && value == lastSessionValue) return
        lastSessionValue = value
        br.com.redesurftank.havalshisuku.models.BottomBarState.publishAndroidAutoLinked(
            value == AndroidAutoTelemetryKeys.SESSION_ACTIVE
        )
        ServiceManager.getInstance().dispatchTelemetryOnly(AndroidAutoTelemetryKeys.SESSION, value)
        if (value == AndroidAutoTelemetryKeys.SESSION_STOPPED) {
            onSessionStopped()
        } else {
            ImpulseStreams.onMapAvailability(mapAvailable())
            if (clusterRequested.get() || ImpulseStreams.mapDemand()) attachIfSessionAllows("session_active")
        }
    }

    private fun onSessionStopped() {
        if (clusterRequested.getAndSet(false)) demandEpoch.incrementAndGet()
        clusterAnswered.set(false)
        mainHandler.removeCallbacks(navigationEndedRunnable)
        navigationActive.set(false)
        ClusterServiceStartLatch.release(ClusterServiceStartLatch.ANDROID_AUTO)
        lastNavigationActiveAtMs.set(0L)
        sessionStopSuppressed.set(false)
        liveSinceMs = 0L
        recoveryInFlight = false
        recoveryDemandEpoch = -1L
        decoderFailurePending = false
        recoveryCount = 0
        lastRecoveryAtMs = 0L
        detachSurface("session_stopped")
        // Clears the HUD and sends "no navigation" to themes at once, when AA owned navigation.
        NavigationOwnership.offer(NavigationSource.ANDROID_AUTO, AndroidAutoNavigationTelemetry.inactive(), force = true)
        sessionDebouncer.reset()
        lastSessionValue = AndroidAutoTelemetryKeys.SESSION_STOPPED
    }

    private fun attachIfSessionAllows(source: String) {
        mainHandler.post { reconcileOutput(source) }
    }

    private fun reconcileOutput(source: String) {
        ImpulseStreams.onMapAvailability(mapAvailable())
        // Re-read demand on the main thread: an older posted enable must not
        // recreate output after a rapid disable or session disconnect.
        if (!streamWanted()) {
            surfaceAttached.set(false)
            notifyHostProjectionFlag(false)
            if (deliveredGeneration != -1L) client.setOutput(null)
            deliveredGeneration = -1L
            AaClusterVideoHost.hide()
            return
        }
        if (!wantsOutput()) {
            // Only a hub widget wants the map: the stream runs into the tee, D3 stays hidden.
            AaClusterVideoHost.hide()
        } else if (!AaClusterVideoHost.isShown()) {
            surfaceAttached.set(false)
            notifyHostProjectionFlag(false)
            if (!AaClusterVideoHost.show(App.getContext())) {
                Log.w(TAG, "CLUSTER awaits Presentation ($source)")
                // The tee input does not need the Presentation; without the tee there is nothing yet.
                if (!teeActive()) return
            } else {
                // "Iniciar serviço na projeção no cluster": once per trip.
                br.com.redesurftank.havalshisuku.services.BottomBarService.requestServiceStartForClusterMap(
                    ClusterServiceStartLatch.ANDROID_AUTO, "AA_CLUSTER_MAP_SHOWN"
                )
            }
        }
        AaClusterVideoHost.ensureTeeOutput()
        AaClusterVideoHost.peekOutput()?.let {
            onSurfaceAvailable(it, AaClusterVideoHost.surfaceGeneration())
        }
    }

    /** The client borrows the owned consumer until an authenticated terminal release. */
    internal fun onSurfaceAvailable(surface: ClusterSurfaceOutput, generation: Long) {
        val epoch = demandEpoch.get()
        if (streamWanted() && surface.isAvailable && deliveredGeneration == generation && deliveredDemandEpoch == epoch) return
        surfaceAttached.set(false)
        notifyHostProjectionFlag(false)
        if (streamWanted() && surface.isAvailable) {
            deliveredGeneration = generation
            deliveredDemandEpoch = epoch
            client.setOutput(surface)
        } else {
            deliveredGeneration = -1L
            client.setOutput(null)
        }
    }

    internal fun onSurfaceDestroyed() {
        deliveredGeneration = -1L
        surfaceAttached.set(false)
        notifyHostProjectionFlag(false)
        client.setOutput(null)
    }

    internal fun onHostAvailable() {
        mainHandler.post { reconcileOutput("presentation_available") }
    }

    private fun detachSurface(reason: String) {
        surfaceAttached.set(false)
        notifyHostProjectionFlag(false)
        mainHandler.post {
            reconcileOutput(reason)
        }
    }

    /**
     * Watchdog (owner's rule): a route is projected and the cluster map is on, but the map has not
     * been live for [AndroidAutoClusterStreamHealth.NOT_LIVE_KICK_AFTER_MS]: whatever made it drop,
     * request it again from scratch, at most once per minute.
     */
    private fun kickIfNotLiveTooLong(nowMs: Long) {
        if (notLiveSinceMs <= 0L) notLiveSinceMs = nowMs
        if (!AndroidAutoClusterStreamHealth.shouldKickNotLive(
                nowMs, notLiveSinceMs, lastNotLiveKickAtMs, recoveryInFlight)) return
        lastNotLiveKickAtMs = nowMs
        notLiveSinceMs = nowMs
        val epoch = demandEpoch.incrementAndGet()
        recoveryCount = 0
        lastRecoveryAtMs = 0L
        decoderFailurePending = false
        deliveredGeneration = -1L
        Log.w(TAG, "CLUSTER watchdog: route + cluster map on but not live; requesting it again")
        ClusterPersistentEventLogger.log("aa_cluster_watchdog_rerequest", mapOf("demand_epoch" to epoch))
        client.setOutput(null)
        mainHandler.postDelayed({
            if (demandEpoch.get() == epoch && wantsOutput()) reconcileOutput("not_live_watchdog")
        }, 250L)
    }

    private fun checkClusterStreamHealth() {
        val nowMs = SystemClock.elapsedRealtime()
        val lastFrameAtMs = AaClusterVideoHost.lastFrameElapsedRealtimeMs()
        if (recoveryInFlight && recoveryDemandEpoch != demandEpoch.get()) {
            recoveryInFlight = false
            recoveryDemandEpoch = -1L
        }
        if (AndroidAutoClusterStreamHealth.shouldResetRecoveryBudget(
                nowMs = nowMs,
                liveSinceMs = liveSinceMs,
                lastFrameAtMs = lastFrameAtMs,
                lastRecoveryAtMs = lastRecoveryAtMs,
                recoveryCount = recoveryCount
            )) {
            ClusterPersistentEventLogger.log(
                "aa_cluster_recovery_budget_rearmed",
                mapOf(
                    "previous_recovery_count" to recoveryCount,
                    "healthy_ms" to (nowMs - lastRecoveryAtMs),
                    "frame_age_ms" to (nowMs - lastFrameAtMs)
                )
            )
            recoveryCount = 0
            lastRecoveryAtMs = 0L
        }
        if (AndroidAutoClusterStreamHealth.shouldRearmExhaustedBudget(nowMs, lastRecoveryAtMs, recoveryCount)) {
            ClusterPersistentEventLogger.log(
                "aa_cluster_recovery_budget_cooldown_rearmed",
                mapOf("previous_recovery_count" to recoveryCount, "since_ms" to (nowMs - lastRecoveryAtMs))
            )
            recoveryCount = 0
            lastRecoveryAtMs = 0L
        }

        if (recoveryInFlight) {
            if (AndroidAutoClusterStreamHealth.isRecoveryTimedOut(nowMs, lastRecoveryAtMs) ||
                AndroidAutoClusterStreamHealth.isFailedRecoveryDue(nowMs, recoveryFailedAtMs)) {
                recoveryFailedAtMs = 0L
                recoveryInFlight = false
                AaClusterVideoHost.setLive(false)
                notifyHostProjectionFlag(false)
                Log.w(TAG, "CLUSTER recovery timed out; reconciling requested output")
                ClusterPersistentEventLogger.log(
                    "aa_cluster_recovery_timeout",
                    mapOf(
                        "elapsed_ms" to (nowMs - lastRecoveryAtMs),
                        "recovery_count" to recoveryCount,
                        "requested" to wantsOutput()
                    )
                )
                if (wantsOutput() &&
                    recoveryCount < AndroidAutoClusterStreamHealth.MAX_RECOVERIES_PER_BURST
                ) {
                    recoveryCount++
                    lastRecoveryAtMs = nowMs
                    recoveryInFlight = true
                    recoveryDemandEpoch = demandEpoch.incrementAndGet()
                    deliveredGeneration = -1L
                    surfaceAttached.set(false)
                    client.setOutput(null)
                    mainHandler.postDelayed({ reconcileOutput("frame_stall_recovery_timeout") }, 250L)
                } else {
                    ClusterPersistentEventLogger.log(
                        "aa_cluster_recovery_burst_exhausted",
                        mapOf("recovery_count" to recoveryCount, "requested" to wantsOutput())
                    )
                }
            }
            return
        }
        if (decoderFailurePending) {
            val requested = wantsOutput()
            if (!requested) {
                decoderFailurePending = false
                return
            }
            val output = AaClusterVideoHost.peekOutput()
            if (!AndroidAutoClusterStreamHealth.shouldRecoverDecoderFailure(
                    pending = true,
                    outputRequested = requested,
                    consumerAvailable = output?.isAvailable == true,
                    nowMs = nowMs,
                    lastRecoveryAtMs = lastRecoveryAtMs,
                    recoveryCount = recoveryCount
                )) return
            decoderFailurePending = false
            recoveryInFlight = true
            recoveryCount++
            lastRecoveryAtMs = nowMs
            val epoch = demandEpoch.incrementAndGet()
            recoveryDemandEpoch = epoch
            deliveredGeneration = -1L
            ClusterPersistentEventLogger.log(
                "aa_cluster_decoder_failure_recovery",
                mapOf("recovery_count" to recoveryCount, "demand_epoch" to epoch)
            )
            // The client waits for authenticated RELEASED before exposing any new output.
            client.setOutput(null)
            mainHandler.postDelayed({
                if (recoveryDemandEpoch != epoch) return@postDelayed
                if (demandEpoch.get() == epoch && wantsOutput() && output?.isAvailable == true) {
                    reconcileOutput("decoder_failure_recovery")
                } else {
                    recoveryInFlight = false
                    recoveryDemandEpoch = -1L
                }
            }, 250L)
            return
        }
        if (!wantsOutput()) {
            notLiveSinceMs = 0L
            requestForActiveRouteIfUnanswered(nowMs)
            return
        }
        if (!surfaceAttached.get()) {
            kickIfNotLiveTooLong(nowMs)
            return
        }
        notLiveSinceMs = 0L

        val speedKmh = ServiceManager.getInstance()
            .getData(CarConstants.CAR_BASIC_VEHICLE_SPEED.value)
            ?.replace(',', '.')
            ?.toFloatOrNull()
        if (!AndroidAutoClusterStreamHealth.shouldRecover(
                nowMs = nowMs,
                liveSinceMs = liveSinceMs,
                lastFrameAtMs = lastFrameAtMs,
                lastRecoveryAtMs = lastRecoveryAtMs,
                recoveryCount = recoveryCount,
                speedKmh = speedKmh
            )) return

        val surface = AaClusterVideoHost.peekOutput() ?: return
        val frameAgeMs = nowMs - maxOf(liveSinceMs, lastFrameAtMs)
        recoveryInFlight = true
        recoveryCount++
        lastRecoveryAtMs = nowMs
        recoveryDemandEpoch = demandEpoch.incrementAndGet()
        deliveredGeneration = -1L
        surfaceAttached.set(false)
        AaClusterVideoHost.setLive(false)
        notifyHostProjectionFlag(false)
        Log.w(
            TAG,
            "CLUSTER frame stall ageMs=$frameAgeMs speedKmh=$speedKmh recovery=$recoveryCount; recycling output"
        )
        ClusterPersistentEventLogger.log(
            "aa_cluster_frame_stall_recovery",
            mapOf(
                "frame_age_ms" to frameAgeMs,
                "speed_kmh" to speedKmh,
                "recovery_count" to recoveryCount
            )
        )
        client.setOutput(null)
        mainHandler.postDelayed({
            if (wantsOutput() && surface.isAvailable) {
                reconcileOutput("frame_stall_recovery")
            } else {
                recoveryInFlight = false
            }
        }, 250L)
    }

    private fun notifyHostProjectionFlag(enabled: Boolean) {
        ServiceManager.getInstance().dispatchServiceManagerEvent(
            br.com.redesurftank.havalshisuku.models.ServiceManagerEventType.AA_CLUSTER_SURFACE,
            enabled
        )
    }

}
