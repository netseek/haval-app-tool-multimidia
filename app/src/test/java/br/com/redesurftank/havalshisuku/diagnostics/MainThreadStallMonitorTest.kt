package br.com.redesurftank.havalshisuku.diagnostics

import org.junit.Assert.assertEquals
import org.junit.Test

class MainThreadStallMonitorTest {

    private fun frame(cls: String, method: String, line: Int) = StackTraceElement(cls, method, "F.kt", line)

    @Test
    fun emptyStack() {
        assertEquals("<no stack>", MainThreadStallMonitor.formatStack(emptyArray(), 5))
    }

    @Test
    fun shortensClassNamesAndJoinsInnermostFirst() {
        val frames = arrayOf(frame("java.lang.Object", "wait", -2), frame("br.com.redesurftank.havalshisuku.X", "run", 42))
        assertEquals("Object.wait:-2 < X.run:42", MainThreadStallMonitor.formatStack(frames, 5))
    }

    @Test
    fun keepsTheFirstAppFrameWhenItIsDeeperThanTheLimit() {
        val frames = arrayOf(
                frame("android.os.BinderProxy", "transactNative", -2),
                frame("android.os.BinderProxy", "transact", 1),
                frame("android.os.Handler", "dispatchMessage", 2),
                frame("br.com.redesurftank.havalshisuku.projectors.InstrumentProjector2", "dismissWarnings", 4100),
                frame("android.os.Looper", "loop", 3)
        )
        assertEquals(
                "BinderProxy.transactNative:-2 < BinderProxy.transact:1 < ... < InstrumentProjector2.dismissWarnings:4100",
                MainThreadStallMonitor.formatStack(frames, 2)
        )
    }
}
