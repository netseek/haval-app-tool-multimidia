package br.com.redesurftank.havalshisuku.projectors

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RefuelReadyAlertTest {
    private val before = "{Msg_IP_Notification_Important_001,Msg_IP_Notification_Important_007}"
    private val after =
        "{Msg_IP_Notification_Important_001,Msg_IP_Notification_Important_007,Msg_IP_Notification_Important_063}"

    @Test
    fun triggersWhenTheCarAddsTheRefuelId() {
        // The exact transition logged on the car on 2026-12-04 (second press).
        assertTrue(RefuelReadyAlert.isNewlyAdded(before, after))
        assertTrue(
            RefuelReadyAlert.isNewlyAdded(
                "Msg_IP_Notification_Important_001",
                "{Msg_IP_Notification_Important_001,Msg_IP_Notification_Important_063}"
            )
        )
    }

    @Test
    fun staysQuietWhileTheIdRemainsInTheHistory() {
        assertFalse(RefuelReadyAlert.isNewlyAdded(after, after))
        // Another warning arriving later must not re-show the popup.
        assertFalse(RefuelReadyAlert.isNewlyAdded(after, after.dropLast(1) + ",Msg_IP_Notification_Important_010}"))
    }

    @Test
    fun firstListSeenNeverTriggers() {
        assertFalse(RefuelReadyAlert.isNewlyAdded(null, after))
        assertFalse(RefuelReadyAlert.isNewlyAdded(before, null))
    }

    @Test
    fun matchesTheWholeIdOnly() {
        assertFalse(RefuelReadyAlert.hasRefuelId("{Msg_IP_Notification_Important_0630}"))
        assertFalse(RefuelReadyAlert.hasRefuelId("{Msg_IP_Notification_Important_06}"))
        assertTrue(RefuelReadyAlert.hasRefuelId(" { Msg_IP_Notification_Important_063 } "))
        assertFalse(RefuelReadyAlert.hasRefuelId(""))
    }

    @Test
    fun labelReadsInfoOnlyWhenTheRefuelAloneHoldsTheWarning() {
        assertEquals(RefuelReadyAlert.KIND_INFO, RefuelReadyAlert.warningKind(hasCanWarning = false, refuelInfoActive = true))
        // A real CAN warning at the same time keeps the red WARN.
        assertEquals(RefuelReadyAlert.KIND_WARN, RefuelReadyAlert.warningKind(hasCanWarning = true, refuelInfoActive = true))
        assertEquals(RefuelReadyAlert.KIND_WARN, RefuelReadyAlert.warningKind(hasCanWarning = true, refuelInfoActive = false))
        // Values the themes compare against.
        assertEquals("info", RefuelReadyAlert.KIND_INFO)
        assertEquals("warn", RefuelReadyAlert.KIND_WARN)
    }
}
