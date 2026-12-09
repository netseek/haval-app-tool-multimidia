# Camera vision: night enhancer + rear detector

Two user options on the camera stream drawn by `streams/GlFanout.kt`. Both are **off by default**. Off, GlFanout uses its
original programs and does no readback. Measurements: `DOCS/handoff/CAMERA-DETECTION-PROBE-2026-12-08.md`, addendum 2026-12-09.

| Piece | File | What it does |
|---|---|---|
| Options | `streams/CameraVisionSettings.kt` | `cameraEnhance` / `cameraDetect` in `haval_prefs`, read live. Warms the detector up when turned on (45 s after start if it is already on at boot) and releases it when turned off. |
| Curves | `streams/CameraToneCurves.kt` | Pure maths: 10 × 4 tile curves (64 bins) from a luma readback. |
| Detector maths | `streams/CameraDetections.kt` | YOLOv8(-seg) decode, per-class NMS, IoU tracker (2 of 3 runs, 350 ms hold), 80 × 80 mask painting. |
| Detector | `streams/CameraDetector.kt` | TFLite 2.16.1 + GPU delegate on thread `impulse-cam-detect`, at most 10 Hz. Label chips drawn with Canvas. Durable `camera_detect` events: `ready`, `stats` every 60 s, `stalled`, `init_failed`, `run_failed`, `released`. |
| Drawing | `streams/GlFanout.kt` | `visionTick()` after each camera frame. It does three things: updates the curves (~3 Hz), reads the rear crop back into the detector's 320 input when it is idle, and uploads the newest mask and label textures. `drawCameraQuad()` switches to the effects program only when an option is on. `drawLabels()` maps boxes through the last `fillQuad` window. |

Rules kept:
- the GL thread never waits on the detector;
- a run longer than 2 s parks the detector for the process;
- the bird's-eye view never gets the mask (the shader masks only `x >= rear crop`);
- the detector reads the **raw** camera, not the enhanced one.

The effects go to every camera output: the cluster card and the hub widgets.

Model: `assets/camera_detect/yolov8n_seg_320_f16.tflite`. It is stored uncompressed (`noCompress "tflite"`) and memory-mapped.
Its GPU program is cached under `codeCacheDir`, token `MODEL_TOKEN`: change the token when the model changes. Only the arm64
TFLite `.so`s are packaged.

Not to use on this GPU (probe 2026-12-08): YOLO11n (wrong output) and 416 input (hangs in `hab_msg_dequeue`).

Off-app check on the car: `scripts/experimental/camera-detection-probe/harness/`.
