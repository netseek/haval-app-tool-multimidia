"""Darken the VectorGT wallpapers and bake the Sport and Eco tints (owner, 2026-12-21).

The four neutral wallpapers get a smooth light that rises from the bottom and fades to black towards the top, darker
and less saturated than before. The Sport and Eco files are then baked from them the way the theme's CSS draws them
live (background-blend-mode: luminosity over --wall-base), so D1 and the WebView keep matching.
Sport is its own artwork instead (owner, 2026-12-21: more saturated, smooth from black to red, visible pyramids). The
theme shows those same files, so nothing is blended live in Sport.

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
BASE = {"SPORT": (0x4A, 0x26, 0x22), "ECO": (0x17, 0x40, 0x3A)}
RED = [(0, (0, 0, 0)), (.12, (52, 3, 2)), (.28, (118, 10, 5)), (.5, (196, 30, 14)), (.75, (255, 92, 52)), (1, (255, 190, 150))]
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


def red(level):
    """Black to saturated red. A plain tint went brown in the lights."""
    at = [stop for stop, _ in RED]
    return np.stack([np.interp(level, at, [c[i] / 255 for _, c in RED]) for i in range(3)], axis=-1)


def sport_gradient():
    """A long black-to-red rise with a mesh of lit pyramids, the same proportions as the scale's facets."""
    yy, xx = np.mgrid[0:720, 0:1920].astype(float)
    t = np.clip((yy - 90) / (700 - 90), 0, 1)
    side = np.clip(1 - ((xx - 960) / 1010) ** 4, 0, 1)
    level = .31 * t ** 1.9 * (.55 + .45 * np.exp(-((xx - 960) / 620) ** 2)) * side
    w, h = 68.0, 59.0
    row = np.floor(yy / h)
    up = 1 - (yy / h - row)                                    # 0 at the base, 1 at the apex
    u = (xx / w + .5 * (row % 2)) % 1 - .5                     # -0.5..0.5 around each apex
    inside = np.abs(u) < (1 - up) / 2
    face = np.where(inside, np.where(u < 0, 1.24, .84), .95)   # lit side, shaded side, gap between pyramids
    edge = np.minimum(np.abs(np.abs(u) - (1 - up) / 2), np.where(inside, np.abs(u), 1)) * w
    line = np.exp(-(edge / 1.3) ** 2) * .3
    show = np.clip((t - .12) / .5, 0, 1)
    level = level * (1 + (face - 1 + line) * show)
    noise = np.random.default_rng(7).uniform(-.5, .5, level.shape)[..., None] / 255   # no banding in the dark end
    return red(level) + noise * (level > .002)[..., None]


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
    save("sport-" + wall.lower() + ".webp", sport_gradient() if wall == "Gradiente"
         else red(lum(load(original.name)) * (0.25 + 0.75 * rise / DARK)[..., 0] * 1.05))
    for mode, base in BASE.items():
        if mode == "SPORT":
            continue
        save(mode.lower() + "-" + wall.lower() + ".webp", tinted(rgb, base))
    print(wall, "mean", round(float(rgb.mean() * 255), 1))
