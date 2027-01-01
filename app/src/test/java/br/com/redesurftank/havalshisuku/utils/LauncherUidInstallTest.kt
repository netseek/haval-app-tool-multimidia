package br.com.redesurftank.havalshisuku.utils

import org.junit.Assert.*
import org.junit.Test

class LauncherUidInstallTest {
    @Test fun rangeMatchesOemForUserZero() {
        for (uid in listOf(10000, 10052, 10999)) assertTrue(LauncherUidInstall.isCompatible(uid))
        for (uid in listOf(null, 0, 9999, 11000, 11003, 110052)) assertFalse(LauncherUidInstall.isCompatible(uid))
    }

    @Test fun successRequiresRealUidAndExplicitHookCleanup() {
        val output = "Success\nIMPULSE_UID_READY\nIMPULSE_UID_ALLOCATED:10052\n" +
                "IMPULSE_UID_DISARMED\nIMPULSE_OEM_FLAG_RESTORED:true\n__LAUNCHER_UID_EXIT:0"
        assertTrue(LauncherUidInstall.firstInstallSucceeded(output, 10052))
        for (marker in listOf("Success", "IMPULSE_UID_READY", "IMPULSE_UID_ALLOCATED:10052",
            "IMPULSE_UID_DISARMED", "IMPULSE_OEM_FLAG_RESTORED:true", "__LAUNCHER_UID_EXIT:0")) {
            assertFalse(marker, LauncherUidInstall.firstInstallSucceeded(output.replace(marker, ""), 10052))
        }
        assertFalse(LauncherUidInstall.firstInstallSucceeded(output, 11003))
        assertFalse(LauncherUidInstall.firstInstallSucceeded(output, 10053))
        assertFalse(LauncherUidInstall.firstInstallSucceeded(output, null))
        assertFalse(LauncherUidInstall.firstInstallSucceeded(output + "\nIMPULSE_UID_CLEANUP_UNCONFIRMED", 10052))
        assertFalse(LauncherUidInstall.firstInstallSucceeded(output + "\nIMPULSE_OEM_FLAG_CLEANUP_UNCONFIRMED", 10052))
        assertFalse(LauncherUidInstall.firstInstallSucceeded(output + "\nIMPULSE_OEM_FLAG_RESTORE_FAILED", 10052))
        assertFalse(LauncherUidInstall.firstInstallSucceeded(output + "\nIMPULSE_UID_PROCESS_UNCONFIRMED", 10052))
    }

    @Test fun updateMustRetainSameCompatibleUid() {
        assertTrue(LauncherUidInstall.updateRetainedUid(10052, 10052, true))
        assertFalse(LauncherUidInstall.updateRetainedUid(10052, 10053, true))
        assertFalse(LauncherUidInstall.updateRetainedUid(11003, 11003, true))
        assertFalse(LauncherUidInstall.updateRetainedUid(10052, 10052, false))
    }

    @Test fun onlyJavaBridgeFromOriginalResourceSurvives() {
        val ref = "bridge();var Se=vr;Se.perform(function(){let t=Se.use(\"com.android.server.pm.Settings\");" +
                "APK_install_finish(); generatePackageInfo();});})();"
        val dir = "/data/local/tmp/impulse-launcher-uid-12345678-1234-1234-1234-123456789012"
        val body = "safe(\"__STOP_PATH__\");"
        val script = LauncherUidInstall.scopedScript(ref, body, dir)
        assertTrue(script.startsWith("bridge();var Se=vr;"))
        assertTrue(script.contains("$dir/stop"))
        assertFalse(script.contains("APK_install_finish"))
        assertFalse(script.contains("generatePackageInfo"))
        for (bad in listOf("not a bridge", "var Se=vr;unreviewed()", ref + "var Se=vr;")) {
            try { LauncherUidInstall.scopedScript(bad, body, dir); fail("Unexpected bridge accepted") }
            catch (_: IllegalArgumentException) { }
        }
    }
}
