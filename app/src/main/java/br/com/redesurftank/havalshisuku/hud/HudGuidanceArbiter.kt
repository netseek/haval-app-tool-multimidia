package br.com.redesurftank.havalshisuku.hud

import br.com.redesurftank.havalshisuku.managers.AndroidAutoNavigationTelemetry.Directions

/**
 * Picks which navigation source the HUD shows. Rule (owner, 2026-11-12): the first source to
 * share active guidance owns the HUD until it stops; the other source is ignored meanwhile.
 * When the owner stops, a source that is still guiding takes over at once.
 *
 * This lives in the HUD layer so neither source depends on the other: Android Auto and CarPlay
 * each just offer their own guidance here. Each source owns its own expiry and reports it as
 * an inactive update (Android Auto: 60 s of silence in AndroidAutoNavigationMonitor; CarPlay:
 * 5 s data freshness in CarPlayHudPolicy).
 *
 * Pure and unsynchronised: HudOverlayController confines it to the main thread.
 */
class HudGuidanceArbiter {
    enum class Source { ANDROID_AUTO, CARPLAY }

    /** The source the HUD is showing; null when nobody is guiding. */
    var owner: Source? = null
        private set

    /** Each source's latest ACTIVE guidance, kept so a handover is instant. */
    private val guiding = LinkedHashMap<Source, Directions>()

    /**
     * Offers [update] from [source]. Returns what the HUD should apply now, or null when the
     * update must be ignored (it comes from the source that does not own the HUD).
     *
     * When the owner stops and the other source is still guiding, the other source's latest
     * guidance is returned instead of the stop, so the HUD switches without a gap.
     */
    fun offer(source: Source, update: Directions): Directions? {
        if (update.active) {
            // Frozen copy: the caller may reuse its lane lists after this returns.
            guiding[source] = update.copy(lanes = update.lanes.map { it.toList() })
            if (owner == null) owner = source
            return if (owner == source) update else null
        }
        guiding.remove(source)
        // A source that doesn't own the HUD cannot clear the owner's guidance.
        if (owner != source) return null
        val next = guiding.entries.firstOrNull()
        owner = next?.key
        return next?.value ?: update
    }
}
