package br.com.redesurftank.havalshisuku.navigation

import br.com.redesurftank.havalshisuku.navigation.CarPlayMapDemandPolicy.Action
import br.com.redesurftank.havalshisuku.navigation.CarPlayMapDemandPolicy.Inputs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The CarPlay map follows Android Auto's map rules, with CarPlay's inputs. */
class CarPlayMapDemandPolicyTest {
    private val all = Inputs(settingOn = true, requested = true, sessionActive = true, navigating = true, mayShowMap = true)

    @Test fun `wanted only when every gate is open`() {
        assertTrue(CarPlayMapDemandPolicy.wanted(all))
        for (closed in listOf(all.copy(settingOn = false), all.copy(requested = false), all.copy(sessionActive = false),
                all.copy(navigating = false), all.copy(mayShowMap = false))) {
            assertFalse("$closed", CarPlayMapDemandPolicy.wanted(closed))
        }
    }

    @Test fun `shows when wanted and keeps it while still wanted`() {
        assertEquals(Action.SHOW, CarPlayMapDemandPolicy.decide(all, shown = false))
        assertEquals(Action.KEEP, CarPlayMapDemandPolicy.decide(all, shown = true))
    }

    @Test fun `a navigation gap alone hides after the debounce, like Android Auto`() {
        assertEquals(Action.HIDE_AFTER_DEBOUNCE, CarPlayMapDemandPolicy.decide(all.copy(navigating = false), shown = true))
    }

    @Test fun `losing the owner, the setting, the request or the link hides at once`() {
        for (closed in listOf(all.copy(mayShowMap = false), all.copy(settingOn = false), all.copy(requested = false),
                all.copy(sessionActive = false), all.copy(sessionActive = false, navigating = false))) {
            assertEquals("$closed", Action.HIDE_NOW, CarPlayMapDemandPolicy.decide(closed, shown = true))
        }
    }

    @Test fun `nothing to do while hidden and not wanted`() {
        assertEquals(Action.KEEP, CarPlayMapDemandPolicy.decide(all.copy(navigating = false), shown = false))
    }

    @Test fun `a route with no answer from the theme asks for the map`() {
        val unanswered = all.copy(requested = false)
        assertTrue(CarPlayMapDemandPolicy.shouldRequestForRoute(unanswered, themeAnswered = false))
        assertFalse(CarPlayMapDemandPolicy.shouldRequestForRoute(unanswered, themeAnswered = true))
        assertFalse(CarPlayMapDemandPolicy.shouldRequestForRoute(all, themeAnswered = false))
        for (closed in listOf(unanswered.copy(settingOn = false), unanswered.copy(sessionActive = false),
                unanswered.copy(navigating = false))) {
            assertFalse("$closed", CarPlayMapDemandPolicy.shouldRequestForRoute(closed, themeAnswered = false))
        }
    }
}
