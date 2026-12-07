# qcarcam direct-client probe — 2026-12-07

Probe only. **No app code changed.** The probe lives in
[scripts/experimental/qcarcam-direct-probe/](../../scripts/experimental/qcarcam-direct-probe/)
(`qcarcam_probe.c`, `bench.sh`, README).

## Answer

**Yes, it works.** A ~16 KB NDK program, run as root, opens qcarcam input 4 through
`/vendor/lib64/libais_client.so` and receives every frame into buffers it allocated itself:

- It ran at a **steady 30.0 fps**: 600/600 frames in each 20 s run, mean gap 33.3 ms, worst gap 42–58 ms, no timeouts or errors.
- Just receiving and releasing frames costs **0.7% of one core**.
- It works with **ION** buffers and with **AHardwareBuffer** (gralloc, R8G8B8). AHardwareBuffer is the buffer type `GlFanout` could bind as an EGLImage with no copy.
- The host also delivers 30.0 fps to `qcarcam_test`, per its own FPS report. Today's chain topping out at 22–26 fps is caused by the dump/convert/pipe path, not by the source.

Frames were verified as real images. The first frame, from both buffer types, was converted to PNG
on the PC (BGR byte order, 1760x720, bird's-eye view on the left, rear camera with guide lines on the right).

## The API this build needs (recovered from the binaries)

`libais_client.so` (NEEDED: `libuhab`, `libmmosal_proprietary`) exports the standard Qualcomm
`qcarcam_*` API, also aliased as `ais_*`. The struct layouts match Qualcomm's public `qcarcam_types.h`:

| Call | What this build wants |
|---|---|
| `qcarcam_initialize(qcarcam_init_t*)` | 32-byte struct: `{u32 flags=0; u32 api_version=0x406; const char* debug_tag; u64 0; u64 0}` (copied from `qcarcam_test`) |
| `qcarcam_query_inputs(p, n, &ret)` | Each entry is 316 bytes. Input 4 reports 1 res = **1760x720 @ 30.0 fps** (offset 0xA4) and 1 color fmt = **0x07080300** (offset 0x120). It is the only input listed. |
| `qcarcam_open(4)` | Returns a handle in about 40–50 ms. Root only (known). |
| `qcarcam_s_buffers(h, qcarcam_buffers_t*)` | `{u32 color_fmt; ptr buffers; u32 n_buffers; u32 flags}`. Each buffer is 80 bytes: 3 planes × `{w,h,stride,size, void* p_buf}` + `n_planes`. **`p_buf` is a dmabuf fd cast to a pointer**: the client `mmap`s it and `habmm_export`s the pages to the host. Only plane 0 is used. The host honours our stride: gralloc's padded 1792 px (5376 B) rows worked. |
| `qcarcam_start(h)` | About 1–3 ms. The first frame arrives about 50 ms later. |
| `qcarcam_get_frame(h, &info, timeout_ns, 0)` | Polling works, so no event callback is needed. `info` u32 at offset 0 = buffer index. rc 6 = timeout. Other fields are seq/timestamps, not decoded. |
| `qcarcam_release_frame(h, idx)` | Hands the buffer back to the host. |
| `qcarcam_stop`, `qcarcam_close`, `qcarcam_uninitialize` | Clean teardown; a second run starts fine. |

The `s_param` calls `qcarcam_test` makes (1 = event callback, 2 = event mask 7, 9, 0x11, 0x16) are all
optional. The probe sets none of them.

## Numbers

Car at 192.168.33.28, 2026-12-07 19:04–19:20. Percentages are of one core. Probe runs are 3
interleaved rounds of 20 s each, and every round gave the same result to ±0.6 pt.

| Path | Delivered | CPU |
|---|---|---|
| **Probe, receive only** (ION, GPU-direct equivalent) | 30.00 fps | **0.66–0.73%** |
| Probe, AHardwareBuffer, receive only (5 s) | 29.99 fps | 1.75% (includes the CPU sample/dump of frame 1) |
| Probe + today's BGR→RGBA half-res convert every 2nd frame, **uncached** ION | 30 in / 15 converted | 21.9–22.5% |
| same, every frame, uncached | 30 / 30 | 43.9–44.4% |
| Probe + convert every 2nd frame, **cached** ION (`-k`) | 30 / 15 | **2.1%** |
| same, every frame, cached | 30 / 30 | **4.1%** |
| **Today's chain at cap 30, live** (Impulse's own stream, measured passively, 2 samples) | 22–26 fps (2026-11-27) | root service 14.0–14.4% + `qcarcam_test` 8.0–8.5% = **~22–23%**. Impulse's main process (pipe read + `glTexSubImage2D`) comes on top and is not attributable. |
| Today's chain at cap 15 (2026-11-27) | 13.9–15.1 fps | ~14% |

Notes on the numbers:

- **Uncached vs cached memory is the big trap.** Reading ION memory that has no CPU cache costs 10× more. A CPU fallback path must use cached buffers *and* bracket reads with `DMA_BUF_IOCTL_SYNC` (start/end). The probe skips the sync, so a cached read can see stale lines. That's fine for timing, not for production.
- In the bench, `qcarcam_test -dumpFrame` run alone came out at 1.1–1.5%. **I don't trust that number.** The live `qcarcam_test` under Impulse costs about 8%. The likely cause is that the bench's shell cleaner fell behind, the 48 MB tmpfs filled and the dump writes failed cheaply. I could not re-check, because Impulse's camera started streaming (19:04 and again around 19:18; nobody was at the car to ask), so I compared against the live chain only.
- The host-side cost (the AVM render on the hypervisor host) is invisible from Android and the same for both paths. `vendor.qti.automotive.qcarcam@1.0-service` stayed at 0 ticks in every run: the client talks to the host over HAB directly.

## What a real integration would take

Replace `qcarcam_test` + dumps + convert + pipe with a **native root helper** that owns the AIS session.
There are two ways to hand frames over, in order of preference:

1. **GPU-direct (AHardwareBuffer ring).**
   - The helper allocates about 5 AHardwareBuffers (R8G8B8, usage GPU_SAMPLED_IMAGE).
   - It sends them once to Impulse over a Unix socket with `AHardwareBuffer_sendHandleToUnixSocket`; the app receives them with `recvHandleFromUnixSocket`, through `HardwareBuffer` / JNI.
   - For each frame it sends only the buffer index.
   - `GlFanout` wraps each buffer once in an EGLImage (`eglGetNativeClientBufferANDROID` → `EGL_NATIVE_BUFFER_ANDROID`) and samples it with an R/B swizzle. Its `drainCamera` changes from `glTexSubImage2D` to "bind EGLImage *k*".
   - The app sends a "done with *k*" back; only then does the helper call `qcarcam_release_frame(k)`.
   - Expected cost: under 1% in the helper plus a few GL calls, with no CPU pixel work anywhere and 30 fps available. The recorder's encoder Surface is fed by the same GPU draw, so recording gets cheaper too.
2. **CPU fallback.** Cached ION + `DMA_BUF_IOCTL_SYNC`, with the helper converting (about 2–4%) and writing into shared memory instead of a pipe. Choose this only if option 1 is blocked.

Risks and unknowns (A confirmar):

- **Adreno sampling of an RGB_888 gralloc buffer as an EGLImage is untested.** If it is refused, use a 4-byte format. The camera format is fixed BGR24, so that would need a GPU-side conversion pass, or the ION/cached fallback.
- **Two clients on input 4 at once is untested.** I deliberately did not try it while Impulse was streaming. The helper must be the only owner, and the existing stray-reaper logic needs to cover it.
- **Buffer-release discipline.** If the app holds an index too long, the host has fewer buffers. With 5 buffers and one frame in flight that's fine, but the helper should time out and reclaim a buffer if the app dies. Socket hang-up → stop/close.
- Death and teardown: SIGKILL of the helper mid-stream was not tested; `qcarcam_test` survives being SIGKILLed today. Add a test that kills the helper and then reopens.
- **Distribution.** The helper must be a root executable. Ship it in the APK as `lib*.so` (extracted to `nativeLibraryDir`) and exec it from the Shizuku root user service, as `qcarcam_test` is today. It dlopens `/vendor/lib64/libais_client.so`, which works from a root process with the `busybox`/su SELinux context. It was not tested from Impulse's `:camera` process context.
- **API stability.** The layouts come from this one firmware (libais_client dated 2024-07-01). Check `query_inputs` (res 1760x720, fmt 0x07080300) at startup and fall back to today's chain on any mismatch.

## Commands and state left on the car

- `/data/local/tmp/qcarcam_probe` (binary) and `/data/local/tmp/qcb/` (bench script, logs) are left in place. Raw frame dumps were deleted. The probe's tmpfs mount was unmounted by `bench.sh`.
- Impulse was not reinstalled or touched; its camera service ran normally throughout.
