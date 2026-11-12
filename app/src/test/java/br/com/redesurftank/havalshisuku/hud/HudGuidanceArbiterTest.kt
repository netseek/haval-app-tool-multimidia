package br.com.redesurftank.havalshisuku.hud

import br.com.redesurftank.havalshisuku.hud.HudGuidanceArbiter.Source.ANDROID_AUTO
import br.com.redesurftank.havalshisuku.hud.HudGuidanceArbiter.Source.CARPLAY
import br.com.redesurftank.havalshisuku.managers.AndroidAutoNavigationTelemetry
import br.com.redesurftank.havalshisuku.managers.AndroidAutoNavigationTelemetry.Directions
import br.com.redesurftank.havalshisuku.managers.AndroidAutoNavigationTelemetry.LaneDirection
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test

/** The HUD's navigation referee: the first source to share guidance keeps the HUD. */
class HudGuidanceArbiterTest {
    private val inactive = AndroidAutoNavigationTelemetry.inactive()
    private val aa = Directions(active = true, street = "Av. Brasil", distance = "250 m", distanceM = 250,
        turn = "TURN_LEFT", turnId = 3)
    private val cp = Directions(active = true, street = "Rua das Flores", distance = "300 m")

    @Test fun `Android Auto first keeps the HUD while CarPlay starts later`() {
        val arbiter = HudGuidanceArbiter()
        assertSame(aa, arbiter.offer(ANDROID_AUTO, aa))
        assertNull(arbiter.offer(CARPLAY, cp))
        assertEquals(ANDROID_AUTO, arbiter.owner)
        val next = aa.copy(distance = "120 m", distanceM = 120)
        assertSame(next, arbiter.offer(ANDROID_AUTO, next))
    }

    @Test fun `CarPlay first keeps the HUD while Android Auto starts later`() {
        val arbiter = HudGuidanceArbiter()
        assertSame(cp, arbiter.offer(CARPLAY, cp))
        assertNull(arbiter.offer(ANDROID_AUTO, aa))
        assertEquals(CARPLAY, arbiter.owner)
    }

    @Test fun `a source that does not own the HUD cannot clear it`() {
        val arbiter = HudGuidanceArbiter()
        arbiter.offer(ANDROID_AUTO, aa)
        assertNull(arbiter.offer(CARPLAY, inactive))
        assertEquals(ANDROID_AUTO, arbiter.owner)
    }

    @Test fun `owner stopping with nobody else guiding hands the HUD its stop`() {
        val arbiter = HudGuidanceArbiter()
        arbiter.offer(ANDROID_AUTO, aa)
        val shown = arbiter.offer(ANDROID_AUTO, inactive)
        assertSame(inactive, shown)
        assertFalse(shown!!.active)
        assertNull(arbiter.owner)
    }

    @Test fun `owner stopping hands over at once to the source still guiding, with its latest cue`() {
        val arbiter = HudGuidanceArbiter()
        arbiter.offer(ANDROID_AUTO, aa)
        arbiter.offer(CARPLAY, cp)
        val newer = cp.copy(distance = "90 m")
        assertNull(arbiter.offer(CARPLAY, newer))
        assertEquals(newer, arbiter.offer(ANDROID_AUTO, inactive))
        assertEquals(CARPLAY, arbiter.owner)
    }

    @Test fun `a waiting source that stopped is not handed the HUD`() {
        val arbiter = HudGuidanceArbiter()
        arbiter.offer(ANDROID_AUTO, aa)
        arbiter.offer(CARPLAY, cp)
        arbiter.offer(CARPLAY, inactive)
        assertFalse(arbiter.offer(ANDROID_AUTO, inactive)!!.active)
        assertNull(arbiter.owner)
    }

    @Test fun `after everyone stops the next source to guide wins again`() {
        val arbiter = HudGuidanceArbiter()
        arbiter.offer(CARPLAY, cp)
        arbiter.offer(CARPLAY, inactive)
        assertSame(aa, arbiter.offer(ANDROID_AUTO, aa))
        assertNull(arbiter.offer(CARPLAY, cp))
        assertEquals(ANDROID_AUTO, arbiter.owner)
    }

    @Test fun `repeated stops from a released source stay ignored`() {
        val arbiter = HudGuidanceArbiter()
        arbiter.offer(ANDROID_AUTO, aa)
        arbiter.offer(ANDROID_AUTO, inactive)
        assertNull(arbiter.offer(ANDROID_AUTO, inactive))
        assertNull(arbiter.offer(CARPLAY, inactive))
    }

    @Test fun `stored guidance cannot be changed by the caller reusing its lane lists`() {
        val lane = mutableListOf(LaneDirection(4, true))
        val lanes = mutableListOf<List<LaneDirection>>(lane)
        val arbiter = HudGuidanceArbiter()
        arbiter.offer(CARPLAY, cp)
        arbiter.offer(ANDROID_AUTO, aa.copy(lanes = lanes))
        lane.clear()
        lanes.clear()
        val handedOver = arbiter.offer(CARPLAY, inactive)!!
        assertEquals(listOf(listOf(LaneDirection(4, true))), handedOver.lanes)
    }
}
