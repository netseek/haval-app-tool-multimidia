package br.com.redesurftank.havalshisuku.utils

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import br.com.redesurftank.havalshisuku.BuildConfig
import br.com.redesurftank.havalshisuku.R
import java.io.File
import java.util.UUID

/** Restricted to the first installation of the signed official Launcher on the Haval Android 9. */
object LauncherUidInstall {
    const val PACKAGE = "com.havalh6.viewer"
    private const val TAG = "LauncherUidInstall"
    private const val BRIDGE_END = "var Se=vr;"
    private const val PAYLOAD_START = "Se.perform(function(){let t=Se.use(\"com.android.server.pm.Settings\")"
    private const val EXIT = "__LAUNCHER_UID_EXIT:"
    private val DIR = Regex("/data/local/tmp/impulse-launcher-uid-[0-9a-f-]{36}")
    data class Result(val ok: Boolean, val message: String, val uid: Int? = null)

    fun isCompatible(uid: Int?): Boolean = uid != null && uid in 10000..10999

    /** NameNotFound is distinct from a PackageManager exception; callers fail closed on other errors. */
    fun installedUid(pm: PackageManager): Int? = try {
        pm.getApplicationInfo(PACKAGE, 0).uid
    } catch (_: PackageManager.NameNotFoundException) {
        null
    }

    /** Reuse only the bundled Java bridge, excluding every original OEM/signature hook. */
    fun scopedScript(reference: String, body: String, directory: String): String {
        require(DIR.matches(directory))
        val at = reference.indexOf(BRIDGE_END)
        require(at >= 0 && reference.lastIndexOf(BRIDGE_END) == at)
        val cut = at + BRIDGE_END.length
        require(reference.substring(cut).startsWith(PAYLOAD_START))
        require(body.indexOf("__STOP_PATH__") >= 0 &&
                body.indexOf("__STOP_PATH__") == body.lastIndexOf("__STOP_PATH__"))
        return reference.substring(0, cut) + "\n" +
                body.replace("__STOP_PATH__", "$directory/stop") + "\n})();\n"
    }

    fun firstInstallSucceeded(output: String, uid: Int?): Boolean {
        return isCompatible(uid) &&
                output.lineSequence().any { it.trim() == EXIT + "0" } &&
                output.contains("IMPULSE_UID_READY") &&
                output.lineSequence().any { it.trim().endsWith("IMPULSE_UID_ALLOCATED:" + uid) } &&
                output.contains("IMPULSE_UID_DISARMED") &&
                output.contains("IMPULSE_OEM_FLAG_RESTORED:") &&
                !output.contains("IMPULSE_UID_CLEANUP_UNCONFIRMED") &&
                !output.contains("IMPULSE_OEM_FLAG_CLEANUP_UNCONFIRMED") &&
                !output.contains("IMPULSE_OEM_FLAG_RESTORE_FAILED") &&
                !output.contains("IMPULSE_UID_PROCESS_UNCONFIRMED") &&
                !output.contains("IMPULSE_UID_DISARM_FAILED") &&
                SilentApkInstall.succeeded(output)
    }

    fun updateRetainedUid(before: Int?, after: Int?, installed: Boolean): Boolean =
        installed && isCompatible(before) && before == after

    private fun badUid(uid: Int): Result =
        Result(false, "UID $uid fora da faixa OEM. Desinstale o Launcher manualmente e instale novamente.", uid)

    private fun text(context: Context, res: Int): String =
        context.resources.openRawResource(res).bufferedReader(Charsets.UTF_8).use { it.readText() }

    /** The UI must pass the stable manifest; no unverified catalog fallback gets a low UID. */
    @Synchronized
    fun installVerified(context: Context, apk: File, manifest: HomeManifest): Result {
        val pm = context.packageManager
        val before = try {
            installedUid(pm)
        } catch (_: Exception) {
            return Result(false, "Não foi possível consultar o UID do Launcher.")
        }
        if (before != null && !isCompatible(before)) return badUid(before)
        // Repeat identity verification for cached APKs, before any root operation.
        try {
            if (!apk.isFile || ImpulseHomeUpdater.sha256Hex(apk) != manifest.sha256 ||
                !ImpulseHomeUpdater.signerMatches(ImpulseHomeUpdater.archiveSigners(pm, apk), manifest.signerSha256)) {
                return Result(false, "APK do Launcher não corresponde ao manifesto oficial.")
            }
            if (pm.getPackageArchiveInfo(apk.absolutePath, 0)?.packageName != PACKAGE) {
                return Result(false, "Não foi possível confirmar a identidade do pacote Launcher.")
            }
        } catch (_: Exception) {
            return Result(false, "Falha ao validar APK do Launcher.")
        }
        if (!ShizukuUtils.isShizukuAvailable()) {
            return Result(false, "Shizuku indisponível; instalação não iniciada.")
        }
        if (before != null) {
            val installed = runCatching { SilentApkInstall.install(apk, PACKAGE) }.getOrDefault(false)
            val after = runCatching { installedUid(pm) }.getOrNull()
            if (after != null && !isCompatible(after)) return badUid(after)
            return if (updateRetainedUid(before, after, installed))
                Result(true, "Launcher atualizado; UID $after preservado.", after)
            else Result(false, "Atualização não confirmada; confira o Launcher.", after)
        }
        if (Build.VERSION.SDK_INT != 28 || context.applicationInfo.uid / 100000 != 0 ||
            !BuildConfig.EMBED_FRIDA_TOOLS) {
            return Result(false, "Instalação com UID OEM disponível apenas na central Android 9 com ferramentas integradas.")
        }
        val suffix = UUID.randomUUID().toString()
        val directory = "/data/local/tmp/impulse-launcher-uid-$suffix"
        val temp = File(context.cacheDir, "launcher-uid-$suffix")
        var created = false
        try {
            if (!temp.mkdir()) return Result(false, "Não foi possível preparar instalação.")
            created = true
            val injector = File(temp, "injector")
            context.resources.openRawResource(R.raw.fridainject).use { input ->
                injector.outputStream().use { input.copyTo(it) }
            }
            val hook = File(temp, "hook.js")
            hook.writeText(scopedScript(text(context, R.raw.system_server),
                text(context, R.raw.launcher_uid_hook), directory))
            val shell = text(context, R.raw.launcher_uid_install)
            val out = ShizukuUtils.runCommandAndGetOutput(arrayOf(
                "sh", "-c", shell, "launcher-uid", apk.absolutePath, injector.absolutePath,
                hook.absolutePath, directory, manifest.sha256))
            // Do not log arbitrary shell output (only fixed diagnostic markers).
            val markers = out.lineSequence().filter {
                it.contains("IMPULSE_UID_") || it.contains("IMPULSE_OEM_") || it.startsWith(EXIT)
            }.joinToString(" | ").take(1000)
            Log.i(TAG, markers)
            val after = runCatching { installedUid(pm) }.getOrNull()
            if (firstInstallSucceeded(out, after)) {
                return Result(true, "Launcher instalado com UID $after.", after)
            }
            if (after != null && !isCompatible(after)) return badUid(after)
            if (out.contains("IMPULSE_UID_NO_SLOT"))
                return Result(false, "Não há UID livre na faixa OEM. Instalação interrompida.", after)
            if (out.contains("IMPULSE_UID_CLEANUP_UNCONFIRMED") ||
                out.contains("IMPULSE_OEM_FLAG_CLEANUP_UNCONFIRMED") ||
                out.contains("IMPULSE_OEM_FLAG_RESTORE_FAILED") ||
                out.contains("IMPULSE_UID_PROCESS_UNCONFIRMED") ||
                out.contains("IMPULSE_UID_DISARM_FAILED") || after != null) {
                return Result(false, "Instalação não confirmada. Reinicie a central parado e confira o UID antes de abrir.", after)
            }
            val lines = out.lineSequence().map(String::trim).toSet()
            val exitCode = lines.firstOrNull { it.startsWith(EXIT) }?.removePrefix(EXIT)?.toIntOrNull()
            val message = when {
                "IMPULSE_OEM_FLAG_UNSUPPORTED" in lines -> "[L-OEM-FLAG] Firmware incompatível com o ajuste temporário OEM."
                "IMPULSE_UID_PM_OEM_DENIED" in lines -> "[L-PM-OEM] O instalador OEM recusou o Launcher."
                "IMPULSE_UID_PM_INTERRUPTED" in lines -> "[L-PM-TIME] A instalação foi interrompida."
                "IMPULSE_UID_PM_UNCONFIRMED" in lines -> "[L-PM-RESULT] O instalador não confirmou a instalação."
                "IMPULSE_UID_PM_STARTED" in lines -> "[L-PM-VERIFY] O Launcher não foi confirmado após a instalação."
                "IMPULSE_UID_HOOK_NOT_READY" in lines -> "[L-INIT] O instalador não ficou pronto."
                exitCode in setOf(21, 22, 23, 24, 25, 26, 27, 28, 30, 31) ->
                    "[L-PREP-$exitCode] A preparação da instalação falhou."
                "IMPULSE_UID_NOT_ROOT" in lines -> "[L-PREP-22] O Shizuku não executou como root."
                "IMPULSE_UID_UNSUPPORTED_OS" in lines -> "[L-PREP-23] Android incompatível com este instalador."
                "IMPULSE_UID_MISSING_TOOL" in lines -> "[L-PREP-24] Falta uma ferramenta na central."
                "IMPULSE_UID_ALREADY_INSTALLED" in lines -> "[L-PREP-26] O Launcher já estava presente ao iniciar."
                else -> "[L-NOREPLY] O aplicativo não recebeu a confirmação do instalador."
            }
            return Result(false, message)
        } catch (e: Exception) {
            Log.w(TAG, "Launcher UID installation failed: " + e.javaClass.simpleName)
            return Result(false, "Falha na instalação controlada; confira o UID e não repita automaticamente.")
        } finally {
            // Only files created by this invocation, never the Launcher or its settings.
            if (created) {
                File(temp, "hook.js").delete()
                File(temp, "injector").delete()
                temp.delete()
            }
        }
    }
}
