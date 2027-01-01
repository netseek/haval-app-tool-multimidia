// Executed inside the existing bundled Java bridge, not the general system_server hook.
// Only the verified launcher's initial PackageSetting can use the normal low allocator.
// Temporarily sets PackageManagerService.APK_install_finish=false and restores it on disarm.
Se.perform(function () {
    const settings = Se.use("com.android.server.pm.Settings");
    const packageBase = Se.use("com.android.server.pm.PackageSettingBase");
    const pms = Se.use("com.android.server.pm.PackageManagerService");
    const third = settings.newUserIdLPwForThirdApp.overload("java.lang.Object");
    const normal = settings.newUserIdLPw.overload("java.lang.Object");
    const stopPath = "__STOP_PATH__";
    const target = "com.havalh6.viewer";
    let armed = false;
    let used = false;
    let timer = null;
    let origInstallFinish = true;
    let flagModified = false;

    try {
        origInstallFinish = Boolean(pms.APK_install_finish.value);
        console.log("IMPULSE_OEM_FLAG_BEFORE:" + origInstallFinish);
        pms.APK_install_finish.value = false;
        flagModified = true;
        console.log("IMPULSE_OEM_FLAG_SET:" + Boolean(pms.APK_install_finish.value));
    } catch (_) {
        console.log("IMPULSE_OEM_FLAG_UNSUPPORTED");
        return;
    }

    function disarm() {
        if (!armed) return;
        armed = false;
        if (timer !== null) clearInterval(timer);
        try {
            third.implementation = null;
            console.log("IMPULSE_UID_DISARMED");
        } catch (_) {
            console.log("IMPULSE_UID_DISARM_FAILED");
        }
        if (flagModified) {
            try {
                pms.APK_install_finish.value = origInstallFinish;
                const readback = Boolean(pms.APK_install_finish.value);
                if (readback === origInstallFinish) {
                    console.log("IMPULSE_OEM_FLAG_RESTORED:" + readback);
                } else {
                    console.log("IMPULSE_OEM_FLAG_RESTORE_FAILED");
                }
            } catch (_) {
                console.log("IMPULSE_OEM_FLAG_RESTORE_FAILED");
            }
        }
    }

    armed = true;
    third.implementation = function (obj) {
        if (!armed || obj === null) return third.call(this, obj);
        let name;
        try {
            name = String(Se.cast(obj, packageBase).name.value);
        } catch (_) {
            return third.call(this, obj);
        }
        if (name !== target) return third.call(this, obj);
        if (used) return -1;
        used = true;
        // The LPw allocator is already called under PackageManager's settings lock.
        // Never reserve a number, overwrite an occupied slot or allocate outside the OEM range.
        let oldIndex;
        try {
            const slots = this.mUserIds.value;
            const size = Number(slots.size());
            if (!Number.isInteger(size) || size < 0) throw new Error("invalid slot table");
            let available = size < 1000;
            for (let i = 0; !available && i < Math.min(size, 1000); i++) {
                if (slots.get(i) === null) available = true;
            }
            if (!available) {
                console.log("IMPULSE_UID_NO_SLOT");
                return -1;
            }
            oldIndex = Number(this.mFirstAvailableUid.value);
            if (!Number.isInteger(oldIndex) || oldIndex < 0) throw new Error("invalid allocation index");
        } catch (_) {
            console.log("IMPULSE_UID_UNSUPPORTED");
            return -1;
        }
        try {
            this.mFirstAvailableUid.value = 0;
            const uid = Number(normal.call(this, obj));
            console.log("IMPULSE_UID_ALLOCATED:" + uid);
            return uid;
        } finally {
            this.mFirstAvailableUid.value = oldIndex;
        }
    };
    // The shell requests detachment after pm exits. An independent deadline disarms the
    // hook and restores APK_install_finish even if the caller crashes or loses Shizuku.
    timer = setInterval(function () {
        try {
            const f = new File(stopPath, "r");
            f.close();
        } catch (_) {
            return;
        }
        disarm();
    }, 250);
    setTimeout(disarm, 120000);
    console.log("IMPULSE_UID_READY");
});
