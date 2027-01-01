import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import assert from "node:assert/strict";
import test from "node:test";

const source = readFileSync(fileURLToPath(new URL("../../app/src/main/res/raw/launcher_uid_hook.js", import.meta.url)), "utf8")
    .replace("__STOP_PATH__", "/data/local/tmp/test/stop");

function harness(slots, { start = 1003, origFlag = true, throwFlag = false } = {}) {
    const log = [], calls = [];
    let timer, deadline, stop = false;
    const ctx = {
        mUserIds: { value: { size: () => slots.length, get: (i) => slots[i] } },
        mFirstAvailableUid: { value: start }
    };
    const pms = throwFlag
        ? { get APK_install_finish() { throw new Error("missing field"); } }
        : { APK_install_finish: { value: origFlag } };
    const third = { implementation: null, call(self, obj) { calls.push(["original", obj?.name?.value]); return 11003; } };
    const normal = { call(self, obj) {
        calls.push(["normal", self.mFirstAvailableUid.value, obj.name.value]);
        const idx = slots.findIndex((entry, i) => i >= self.mFirstAvailableUid.value && entry === null);
        if (idx >= 0) { slots[idx] = obj; return 10000 + idx; }
        slots.push(obj);
        return 10000 + slots.length - 1;
    }};
    vm.runInNewContext(source, {
        Se: {
            perform: f => f(),
            use: name => {
                if (name.endsWith(".Settings")) {
                    return {
                        newUserIdLPwForThirdApp: { overload: () => third },
                        newUserIdLPw: { overload: () => normal }
                    };
                }
                if (name.endsWith(".PackageManagerService")) return pms;
                return {};
            },
            cast: obj => obj
        },
        console: { log: line => log.push(line) },
        File: class { constructor() { if (!stop) throw Error("absent"); } close() {} },
        setInterval: f => { timer = f; return 7; }, clearInterval: () => {},
        setTimeout: f => { deadline = f; }
    });
    return {
        ctx, pms, log, calls, third, normal,
        invoke: name => third.implementation.call(ctx, { name: { value: name } }),
        stop: () => { stop = true; timer(); }, expire: () => deadline()
    };
}

test("only Launcher uses normal allocator and index is restored; second attempt refused", () => {
    const slots = Array(1010).fill({}); slots[52] = null;
    const h = harness(slots, { origFlag: true });
    assert.equal(h.pms.APK_install_finish.value, false);
    assert.ok(h.log.includes("IMPULSE_OEM_FLAG_BEFORE:true"));
    assert.ok(h.log.includes("IMPULSE_OEM_FLAG_SET:false"));
    assert.equal(h.invoke("org.other.app"), 11003);
    assert.equal(h.ctx.mFirstAvailableUid.value, 1003);
    assert.equal(h.invoke("com.havalh6.viewer"), 10052);
    assert.equal(h.ctx.mFirstAvailableUid.value, 1003);
    assert.equal(slots[52].name.value, "com.havalh6.viewer");
    assert.equal(h.invoke("com.havalh6.viewer"), -1);
    assert.deepEqual(h.calls, [["original", "org.other.app"], ["normal", 0, "com.havalh6.viewer"]]);
    assert.ok(h.log.includes("IMPULSE_UID_ALLOCATED:10052"));
    h.stop();
    assert.equal(h.pms.APK_install_finish.value, true);
    assert.ok(h.log.includes("IMPULSE_OEM_FLAG_RESTORED:true"));
});

test("no free low UID does not allocate high UID or overwrite an occupied slot", () => {
    const slots = Array(1010).fill({}); slots[1003] = null;
    const h = harness(slots);
    assert.equal(h.invoke("com.havalh6.viewer"), -1);
    assert.equal(h.calls.length, 0);
    assert.equal(h.ctx.mFirstAvailableUid.value, 1003);
    assert.ok(h.log.includes("IMPULSE_UID_NO_SLOT"));
});

test("restores index when native allocation throws", () => {
    const slots = Array(1010).fill({}); slots[1] = null;
    const h = harness(slots);
    h.normal.call = () => { throw Error("allocation failed"); };
    assert.throws(() => h.invoke("com.havalh6.viewer"), /allocation failed/);
    assert.equal(h.ctx.mFirstAvailableUid.value, 1003);
});

test("stop file and deadline independently remove implementation and restore OEM flag", () => {
    const a = harness([], { origFlag: true }), b = harness([], { origFlag: false });
    a.stop(); b.expire();
    assert.equal(a.third.implementation, null);
    assert.equal(a.pms.APK_install_finish.value, true);
    assert.ok(a.log.includes("IMPULSE_UID_DISARMED"));
    assert.ok(a.log.includes("IMPULSE_OEM_FLAG_RESTORED:true"));
    assert.equal(b.third.implementation, null);
    assert.equal(b.pms.APK_install_finish.value, false);
    assert.ok(b.log.includes("IMPULSE_UID_DISARMED"));
    assert.ok(b.log.includes("IMPULSE_OEM_FLAG_RESTORED:false"));
});

test("aborts cleanly when APK_install_finish is absent", () => {
    const h = harness([], { throwFlag: true });
    assert.equal(h.third.implementation, null);
    assert.ok(h.log.includes("IMPULSE_OEM_FLAG_UNSUPPORTED"));
    assert.ok(!h.log.includes("IMPULSE_UID_READY"));
});

test("no unrelated signature or security hook is included", () => {
    assert.doesNotMatch(source, /generatePackageInfo|FakeGApps|iptables|setenforce|SigningDetails/);
});
