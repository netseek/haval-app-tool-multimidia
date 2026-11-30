# CarPlay cluster map via an in-process helper (early-mount redesign)

Status: **stage 1 validated on the car by a manual mount** (2026-11-30); stages 2-4 not started. Owner decision: replace the Frida cold attach for
the CarPlay cluster map with a helper that lives in the CarPlay host from process start, the same
shape as the Android Auto cluster patch.

## Why the current bridge cannot deliver the map

- **Timing.** The Frida cold attach must inject, arm and release within the patched service's 10 s
  `onCreate` gate. On loaded boots (load average 13–19) it reached READY on 2 of 7 boots (11-27). The
  OEM libs then load anywhere from 1.5 to 30 s after release, so the lease has to survive that too.
- **Advertisement.** Even when READY, the map failed at the native grant:
  - status 6 (`registrationUnavailable`), left over from a first attempt that was most likely 7
    (`publicationFailedPinned`).
  - The bridge adds its secondary display ("impulse-navigation-v1", type 111) only when Impulse
    grants a Surface, mid-session, after the phone has already read the display list.
  - Rafael's .153 build saw the same: READY plus a Surface grant, but zero frames.
- **A working implementation on this head unit** advertises an *alternate screen* when the session
  is set up, from a helper library that is in the CarPlay host from process start (static study of
  its public APK, nothing copied).

## OEM facts (car libs, `/vendor/app/TsCarPlayService/lib/arm64`, pulled 11-27)

- `libAirPlay_ts.so` exports the alternate-screen advertisement API, but nothing calls it:
  - `AirPlayInfoArrayAddAltScreenDisplay` (0x33d70)
  - `AirPlayInfoArrayAddAltScreenDisplayWithViewAreas` (0x344a8)
  - it also exports `AirPlayReceiverSessionShowUI`, `AirPlayReceiverSessionRequestUI` and
    `AirPlayReceiverSessionForceKeyFrame`.
- `libcarplaystack.so` builds the display list. It calls only the Main variants, both through PLT:
  - `AirPlayInfoArrayAddMainScreenDisplay`: JUMP_SLOT GOT 0x254e8
  - `AirPlayInfoArrayAddMainScreenDisplayWithViewAreas`: JUMP_SLOT GOT 0x254d8
  - It imports `AirPlayReceiverSessionHasFeatureAltScreen`, so the stack already knows the feature.
- `libAirPlay_ts.so` drives screen video through PLT imports that `libcarplaystack.so` implements (the
  `CarPlayScreenStream*` functions behind the `ScreenStream*_f` interface): `ScreenStreamCreate`,
  `ScreenStreamSetAVCC`, `ScreenStreamProcessData` and the rest.

So every hook this design needs is a **GOT slot rewrite** in an already-loaded OEM library. There is
no inline code patching and no Frida.

## Components

1. **Native helper** `libimpulse_cp_cluster.so` (new, our own code, NDK). Its constructor is inert
   unless `/data/local/tmp/impulse-carplay-cluster.enable` exists (it also holds the config).
   - It never runs with an empty or invalid config: no hooks, stock behaviour.
   - **Advertise.** It rewrites the two `AirPlayInfoArrayAddMainScreenDisplay*` GOT slots in
     `libcarplaystack.so`. The wrapper calls the original, then
     `AirPlayInfoArrayAddAltScreenDisplay*` with the cluster geometry (D3 1920×720 or the theme
     rect; physical mm; 30 fps). It only does so when the config enables it and
     `AirPlayReceiverSessionHasFeatureAltScreen` says the phone supports it.
   - **Capture.** It rewrites the `ScreenStream*` GOT slots in `libAirPlay_ts.so`. Streams belonging
     to the alternate display (by UUID/type at Create/Start) have their AVCC and NAL units forwarded
     over a local socket to Impulse; the original call still runs, so the OEM pipeline stays intact.
     Main-screen streams pass through untouched.
   - **Control.** On Impulse's request it calls `AirPlayReceiverSessionShowUI` for the alternate
     display with a map URL, plus ForceKeyFrame and night mode.
   - Fail-safe: any hook failure leaves the slot stock and logs the reason.
2. **Patched service** `TsCarPlayService.apk`. It is today's b61f0e4d (v14 HVAC/camera patches) plus
   a loader that loads the helper right after the OEM native libs load in `CarPlayService.onCreate`.
   The cold gate becomes unnecessary: remove it, or leave it inert without a nonce.
3. **Mount**: the APK plus a staged `lib/arm64` dir (stock libs + helper) plus an empty `oat` dir.
   - The mounted APK **keeps the stock file's mtime**. Otherwise a PMS rescan on a system_server
     restart re-verifies it, fails "Signature mismatch for shared user" (android.uid.system), and
     removes CarPlay until a reboot.
   - Mount only after checking the stock APK sha256.
   - **Stage 1:** the existing CarPlayPatchManager mount plus its boot host reload. The new host loads
     the helper long before a phone session, so nothing races.
   - **Stage 2:** an early mount from `App.attachBaseContext`, like `aa-cluster-mount-early.sh`. It
     avoids the reload when it lands before `com.ts.carplay` forks (~12–13 s); otherwise stage 1
     remains the fallback.
4. **Impulse receiver.** A local socket server receives AVCC and NAL units. A MediaCodec decoder
   renders them into the D3 slot (the CarPlay clean-map slot in `InstrumentProjector2`, same
   eligibility policy as today), mirroring `AaClusterVideoHost` for Android Auto.
   - NavigationOwnership still decides the owner (first source wins). CarPlay and AA code stay
     isolated.
5. **Retire** the Frida cold-attach path for the map once stage 1 streams. CarPlayBridgeBootstrap
   then stays off; it remains in the tree until removal is agreed with Rafael and mumu.

## Staged plan (car validation at each step)

1. Helper skeleton plus loader. It logs that it loaded and which GOT slots it found, with no
   rewrites. Check that CarPlay works normally: UI, audio, HVAC/camera patches.
2. Advertise the alternate screen; log the phone's response, alt-stream Create/Start and AVCC. Needs
   an iPhone session.
3. Forward frames to Impulse; decode on D3; ShowUI and keyframe requests; ownership and eligibility.
4. Early mount (stage 2), then retire the bridge for the map.

## Stage 1 result (car, 2026-11-30 19:20, parked, no phone)

Manual mount of the loader-patched service (sha256 93604ba6..., b61f0e4d + loader) and of a staged
lib/arm64 (12 stock libs + helper), stock mtime 1719888200 kept, stock APK sha256 03cc69d1... checked
first; `kill -TERM` of com.ts.carplay (6610 -> 29996), then the SystemUI/AppList refresh.

- Helper loaded (uid 1000). Both advertisement slots and HasFeatureAltScreen in libcarplaystack
  resolve to libAirPlay_ts at the offsets read offline.
- libAirPlay_ts stream slots: ScreenStreamCreate -> libCoreUtils_ts; Start, Stop, SetAVCC,
  ProcessData, SetWidthHeight -> libcarplay_proxy_ts. ScreenStreamFinalize is not imported.
- The four alternate-screen APIs resolve with dlsym. No crash, no tombstone, no Frida in the process.
- Every slot is inside GNU_RELRO and the libs are BIND_NOW: stage 2 must mprotect the page
  read-write, store the pointer, and restore read-only.
- Not yet checked: CarPlay with a phone on this host (UI, audio, HVAC/camera patches).
- Undone by a reboot (CarPlayPatchManager remounts b61f0e4d).

## Latent issue found on the way: the current mount does not keep the stock mtime

CarPlayPatchManager bind-mounts TsCarPlayApp/Service APKs dated 2026-11-22 over files dated 2024-07-01.
If system_server restarts while mounted, PMS rescans and may reject the debug-signed APK of a shared
system uid ("Signature mismatch"), removing CarPlay until a reboot (documented by the working
implementation; not reproduced here). The integration step must `touch -r` the stock file first.

## Risks and open points

- Which alt-screen geometry, fps and features the phone accepts (`a confirmar`); start from the
  working implementation's constraints: fps 30/60, URL size limit, physical size required.
- Whether the alt display changes the main screen behaviour (a confirmar).
- The helper runs inside a system-uid process: crashes take CarPlay down. Keep it small, never throw
  across the C ABI, and keep everything behind the flag.
- Rebuilding the service APK needs apktool, which is not on this PC (Rafael's pinned 3.0.2 jar), or a
  small dex-level edit like the gate16 experiment.
- Regression contract (docs/carplay-cluster-regression-contract.md, Regra 30) pins the service MD5:
  every new APK needs the contract, `verify_regression_lock.py` and the bridge `SERVICE_MD5` updated.
