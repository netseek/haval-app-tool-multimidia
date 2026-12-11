# Camera vision: night enhancer + rear detector

> **2026-12-11:** detection is parked (owner: unreliable at speed). `CameraVisionSettings.DETECTION_ENABLED = false`
> ignores what the theme sends; the code, model and Minimalist's "Detecção de objetos" row are still there (the row
> does nothing). The night enhancer gained a de-bloom step, see "De-bloom" below.

Two options on the camera stream drawn by `streams/GlFanout.kt`. They are set by the cluster theme through
`window.Android.setClusterCameraVision(enhance, detect)` (bridge 1.0.5); the app's own settings no longer show them
(removed 2026-12-10). Minimalist 1.0.11 has them under Câmera > Avançado: "Melhoria noturna" (default Sim) and
"Detecção de objetos" (default Não), and sends its saved values each time it loads. Until a theme sends them both are
off, and GlFanout then uses its original programs and does no readback. Measurements: `DOCS/handoff/CAMERA-DETECTION-PROBE-2026-12-08.md`, addendum 2026-12-09.

| Piece | File | What it does |
|---|---|---|
| Options | `streams/CameraVisionSettings.kt` | `cameraEnhance` / `cameraDetect` in `haval_prefs`, written by `set()` (bridge), read live. Warms the detector up when turned on (45 s after start if it is already on at boot) and releases it when turned off. |
| De-bloom | `streams/CameraVeil.kt` | Pure maths: the lamp-glow veil per readback cell (dark channel, local min, blur), scaled by darkness. |
| Curves | `streams/CameraToneCurves.kt` | Pure maths: 10 × 4 tile curves (64 bins) from a luma readback. |
| Detector maths | `streams/CameraDetections.kt` | YOLOv8(-seg) decode (score ≥ 0.30, every class), per-class NMS, IoU tracker (2 of 3 runs, 350 ms hold, box eased 0.6 per run), 160 × 160 mask: the instance logit interpolated between the 80 × 80 protos, 0.5 on the edge, 40 % of the last mask kept. |
| Detector | `streams/CameraDetector.kt` | TFLite 2.16.1 + GPU delegate on thread `impulse-cam-detect`, at most 10 Hz. Label chips drawn with Canvas. Durable `camera_detect` events: `ready`, `stats` every 60 s, `stalled`, `init_failed`, `run_failed`, `released`. |
| Drawing | `streams/GlFanout.kt` | `visionTick()` after each camera frame. It does three things: updates the curves (~3 Hz), reads the rear crop back into the detector's 320 input when it is idle, and uploads the newest mask and label textures. `drawCameraQuad()` switches to the effects program only when an option is on. `drawLabels()` maps boxes through the last `fillQuad` window. |

Rules kept:
- the GL thread never waits on the detector;
- a run longer than 2 s parks the detector for the process;
- the bird's-eye view never gets the mask (the shader masks only `x >= rear crop`);
- the detector reads the **raw** camera, not the enhanced one, shrunk with 4 bilinear taps per pixel (`camDet`): one tap
  aliased, which cost a dark SUV 0.44 → 0.32 (car frame, 2026-12-10);
- the shader tints and brightens inside the mask and draws a thin outline where the mask crosses 0.5; the track's fade
  rides in the mask's rgb (tint × fade).

The effects are drawn only on the cluster's own camera picture (the output Impulse does not own,
`ClusterCameraHost`). Hub subscribers - impulse-home's widgets and its recorder - get the plain camera, so recordings
keep the raw image (owner, 2026-12-10: enhancement/detection for recordings, if ever, as post-processing in the player).
Nothing is computed while only subscribers watch.

While detection is on for a shown rear picture and the model is still loading (2-9 s), GlFanout draws a small pulsing
"Detecção iniciando" chip centred at the bottom of the picture, above the theme's bottom bar (`drawLoadingChip`, `CameraDetector.ready` / `failed`).

Model: `assets/camera_detect/yolov8n_seg_320_f16.tflite`. It is stored uncompressed (`noCompress "tflite"`) and memory-mapped.
Its GPU program is cached under `codeCacheDir`, token `MODEL_TOKEN`: change the token when the model changes. Only the arm64
TFLite `.so`s are packaged.

Not to use on this GPU (probe 2026-12-08): YOLO11n (wrong output) and 416 input (hangs in `hab_msg_dequeue`).

Off-app check on the car: `scripts/experimental/camera-detection-probe/harness/`.

## De-bloom (2026-12-11)

This camera wraps every street lamp and headlight in a milky glow. The old tile equalisation (CLAHE) re-stretched that
glow in its own tile, so the lift made the haze brighter. Now, per frame (~3 Hz, same readback):

1. the readback carries luma (r) and the darkest channel (g);
2. `CameraVeil.build`: dark channel, local minimum (2 cells), Gaussian blur (3 cells), × 0.85 × darkness, capped 0.65:
   the veil map, smoothed in time like the curves and uploaded as a 160 × 64 texture;
3. the curves are built from the luma with the veil taken out (`CameraVeil.clear`), with tile equalisation off
   (`EQ_MIX = 0`) and a lower target (`TARGET_MEAN = 0.30`);
4. the shader: light unsharp (1 px, 0.35, threshold 0.02), `(y - v) / (1 - v)`, then the curve, all as one gain on the
   pixel so colour stays.

Daylight frames have darkness 0, so no veil: the day picture is as before. Tuned on the owner's recordings of
2026-12-09 19:43–20:08 (rear camera, USB stick, impulse-home recorder). Comparison:
`DOCS/handoff/camera-night-debloom-before-after.jpg`. Checked on the car with the harness on those frames (old vs new
shader, same frames). Offline prototype: numpy, kept in the session scratchpad only.

Not done: noise in a big lamp's glow grows with the gain (capped at 1 / (1 - 0.65) ≈ 2.9×). Next candidate: a tiny
low-light model (SCI) on the readback producing the curve map; only if it clearly beats this.
