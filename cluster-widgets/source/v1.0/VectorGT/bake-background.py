"""Generate the VectorGT wallpaper once, off the cluster. Requires NumPy and Pillow."""
from pathlib import Path
import numpy as np
from PIL import Image

# Soft blue light at the foot of the display. Fade to black inside the
# custom card boundaries so the native and WebView backgrounds meet cleanly.
y, x = np.ogrid[:720, :1920]
u = abs(x - 959.5)
light = np.exp(-((y - 556) / 145) ** 2 - (u / 280) ** 2)
for t in (np.clip((650 - y) / 80, 0, 1), np.clip((360 - u) / 102, 0, 1)):
    light *= t * t * (3 - 2 * t)
# A single colour ramp keeps the embedded PNG small.
image = Image.fromarray(np.rint(255 * light).astype("uint8"))
ramp = np.linspace([0, 0, 0], [28, 73, 118], 256)
image.putpalette(np.rint(ramp).astype("uint8").tobytes())
image.save(Path(__file__).with_name("car-bg.png"), optimize=True)
