"""Darken the VectorGT wallpapers and bake the Sport and Eco tints (owner, 2026-12-21).

The four neutral wallpapers get a smooth light that rises from the bottom and fades to black towards the top, darker
and less saturated than before. The Sport and Eco files are then baked from them the way the theme's CSS draws them
live (background-blend-mode: luminosity over --wall-base), so D1 and the WebView keep matching.

Run once from this folder: python tone-walls.py [--check]. Needs NumPy and Pillow. Keeps the originals as *.orig.*.
"""
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image

root = Path(__file__).resolve().parent
NEUTRAL = {"Gradiente": "car-bg.png", "Prisma": "prisma.webp", "Fluxo": "fluxo.webp", "Matriz": "matriz.webp"}
# Must equal --wall-base in src/vector.css.
BASE_OLD = {"SPORT": (0x82, 0x0F, 0x04), "ECO": (0x13, 0x55, 0x4A)}
BASE = {"SPORT": (0x5A, 0x1C, 0x16), "ECO": (0x17, 0x40, 0x3A)}
DARK, GREY = 0.62, 0.45          # overall level, share of each pixel's colour moved to grey


def lum(c):
    return 0.3 * c[..., 0] + 0.59 * c[..., 1] + 0.11 * c[..., 2]


def set_lum(base, l):
    """W3C compositing SetLum(base, l), the luminosity blend mode."""
    c = base + (l - lum(base))[..., None]
    lo, hi, mid = c.min(axis=-1), c.max(axis=-1), lum(c)
    with np.errstate(divide="ignore", invalid="ignore"):
        low = np.where(lo < 0, mid / np.maximum(mid - lo, 1e-6), 1.0)
        high = np.where(hi > 1, (1 - mid) / np.maximum(hi - mid, 1e-6), 1.0)
    scale = np.minimum(low, high)[..., None]
    return np.clip(mid[..., None] + (c - mid[..., None]) * scale, 0, 1)


def tinted(neutral, base):
    return set_lum(np.broadcast_to(np.array(base, float) / 255, neutral.shape), lum(neutral))


def load(name):
    return np.asarray(Image.open(root / name).convert("RGB"), float) / 255


def save(name, rgb):
    image = Image.fromarray(np.rint(np.clip(rgb, 0, 1) * 255).astype("uint8"))
    if name.endswith(".png"):
        image.save(root / name, optimize=True)
    else:
        image.save(root / name, quality=95)


if "--check" in sys.argv:
    # The blend math against the shipped Sport/Eco files baked by bake-modes.py in Chrome.
    for mode, base in BASE_OLD.items():
        for wall, name in NEUTRAL.items():
            ours = tinted(load(name), base)
            theirs = load(mode.lower() + "-" + wall.lower() + ".webp")
            print(mode, wall, "mean abs error", round(float(np.abs(ours - theirs).mean() * 255), 2))
    sys.exit()

y = np.arange(720, dtype=float)[:, None, None]
t = np.clip((y - 60) / (650 - 60), 0, 1)
rise = DARK * (0.08 + 0.92 * t * t * (3 - 2 * t))            # black at the top, the light grows towards the bottom
for wall, name in NEUTRAL.items():
    original = root / name.replace(".", ".orig.", 1)
    if not original.exists():
        shutil.copy(root / name, original)
    rgb = load(original.name)
    grey = lum(rgb)[..., None]
    rgb = (rgb + (grey - rgb) * GREY) * rise
    save(name, rgb)
    for mode, base in BASE.items():
        save(mode.lower() + "-" + wall.lower() + ".webp", tinted(rgb, base))
    print(wall, "mean", round(float(rgb.mean() * 255), 1))
