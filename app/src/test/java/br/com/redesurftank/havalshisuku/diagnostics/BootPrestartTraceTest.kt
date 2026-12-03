package br.com.redesurftank.havalshisuku.diagnostics

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BootPrestartTraceTest {
    private val bootEpochMs = 1_796_290_320_000L

    private val sample =
            """
            --------- beginning of main
              1796290330.123  1500  1520 W BeanInputService: BeanAdapterManager, onDataChanged: s=sys.other.keyevent_notify, s1={2006,1}
              1796290330.300  1500  1520 W BeanInputService: BeanAdapterManager, onDataChanged: s=sys.other.keyevent_notify, s1={2006,0}
              1796290331.000  2222  2230 I SomeOem: car.basic.seat_belt_warning={1,0,0,0,0}
              1796290332.000  4242  4250 W ServiceManager: car.basic.tirepress_warning={0,0,1,0}
              1796290333.000  1500  1520 W BeanInputService: unrelated line
            garbage without a timestamp keyevent_notify
            """.trimIndent()

    @Test
    fun keepsMatchingLinesFromOtherProcessesWithElapsedTime() {
        val lines = BootPrestartTrace.filter(sample, ownPid = 4242, bootEpochMs = bootEpochMs)

        assertEquals(3, lines.size)
        assertEquals(10_123L, lines[0].elapsedMs)
        assertEquals(1500, lines[0].pid)
        assertTrue(lines[0].text.startsWith("W BeanInputService:"))
        assertTrue(lines[1].text.endsWith("s1={2006,0}"))
        assertEquals(11_000L, lines[2].elapsedMs)
        assertTrue(lines[2].text.contains("seat_belt_warning"))
    }

    @Test
    fun dropsOwnProcessLines() {
        val lines = BootPrestartTrace.filter(sample, ownPid = 4242, bootEpochMs = bootEpochMs)
        assertTrue(lines.none { it.pid == 4242 })
    }

    @Test
    fun capsLineCount() {
        val lines = BootPrestartTrace.filter(sample, ownPid = 0, bootEpochMs = bootEpochMs, maxLines = 2)
        assertEquals(2, lines.size)
    }

    @Test
    fun emptyOutputGivesNoLines() {
        assertTrue(BootPrestartTrace.filter("", ownPid = 1, bootEpochMs = 0L).isEmpty())
    }
}
