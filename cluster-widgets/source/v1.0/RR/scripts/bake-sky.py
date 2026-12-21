"""Draws the night sky. Needs numpy and Pillow.

car-bg.png is the cluster wallpaper: a night valley. Impulse paints it under the car's own graphics and again over
the car's clock, fuel and battery (<nativeMasks>). assets/sky.webp is the same picture without the stars, for the
page: there src/rr-stars.js moves them.
assets/mist.css holds the light inside the wings and on the rings of the orb
(src/rr-gauges.js): two clouds that take turns, and the bright edge with its dust. Only their alpha counts.
They are written as data: Chrome refuses a mask from another file when index.html is opened from the disk.
"""
import base64
import io
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H, S = 1920, 720, 2
CX, CY = 960, 222                       # the orb (src/rr.css)
root = Path(__file__).resolve().parents[1]
rng = np.random.default_rng(7)
y, x = np.mgrid[0:H, 0:W].astype(float)
across = np.abs(x - CX)


def smooth(value):
    value = np.clip(value, 0, 1)
    return value * value * (3 - 2 * value)


def drawn(paint):
    image = Image.new("L", (W * S, H * S))
    paint(ImageDraw.Draw(image))
    return np.asarray(image.resize((W, H), Image.LANCZOS), dtype=float) / 255


def noise(cells_x, cells_y, width=W, height=H):
    grid = Image.fromarray((rng.random((cells_y, cells_x)) * 255).astype("uint8"))
    return np.asarray(grid.resize((width, height), Image.BICUBIC), dtype=float) / 255


# Nearly black and nearly grey; the light comes from the top edge, as if from beyond the panel.
light = 5.0 * np.exp(-((y - 60) / 260) ** 2)
light += 128 * np.exp(-(across / 400) ** 2 - y / 9) + 46 * np.exp(-(across / 640) ** 2 - y / 44)
light += 13 * np.exp(-(across / 300) ** 2 - ((y - CY) / 150) ** 2)                # glow behind the orb
# The Milky Way, rising from the valley to the upper right.
along, off = (x - CX) * 0.94 - (y - 330) * 0.34, (x - CX) * 0.30 + (y - 330) * 0.95
dust = 0.5 * noise(18, 8) + 0.3 * noise(44, 18) + 0.2 * noise(110, 44)
band = np.exp(-((off + 90) / 95) ** 2) * smooth((dust - 0.28) / 0.42)
light += 23 * band * smooth((400 - y) / 160) * (0.45 + 0.55 * np.exp(-(along / 620) ** 2))

# Mountains: three ridges, each nearer one lower in the middle and darker. The last light stands behind them.
HORIZON = 392
glow = np.exp(-(across / 560) ** 2) * np.exp(-np.abs(y - HORIZON + 6) / 46)
light += 50 * glow
sky_part = np.ones((H, W))
for height, base, tone, seed in ((58, 0, 9.0, 5), (84, 6, 6.0, 9), (120, 12, 3.0, 14)):
    line = np.interp(np.arange(W), np.linspace(0, W, seed * 4), rng.random(seed * 4))
    line = 0.62 * line + 0.26 * np.interp(np.arange(W), np.linspace(0, W, seed * 13), rng.random(seed * 13)) \
        + 0.12 * np.interp(np.arange(W), np.linspace(0, W, seed * 40), rng.random(seed * 40))
    valley = 0.10 + 0.90 * smooth((np.abs(np.arange(W) - CX) - 60 * (1 + base / 6)) / 780)
    top = HORIZON + base * 0.4 - height * valley * (0.45 + line)
    inside = smooth((y - top) / 1.6) * (y < HORIZON + base * 0.5 + 60)
    haze = tone * (0.55 + 0.9 * np.exp(-(HORIZON - y).clip(0) / 26)) * np.exp(-(across / 760) ** 2)
    rim = 15 * np.exp(-((y - top) / 1.5) ** 2) * np.exp(-(across / 520) ** 2)
    light = light * (1 - inside) + (haze + rim * 0.6) * inside
    sky_part *= 1 - inside

# The floor: still water that carries the last light towards the driver. No lane marks: the car draws its own.
ground = smooth((y - HORIZON - 2) / 5)
far = np.clip((y - HORIZON) / (H - HORIZON), 0, 1)
ripple = noise(7, 150) * 0.6 + noise(16, 240) * 0.4
water = 40 * np.exp(-(across / (90 + 420 * far)) ** 2) * np.exp(-far * 2.1) * (0.5 + 0.9 * ripple)
water += 9 * np.exp(-(across / 620) ** 2) * np.exp(-far * 1.6) * (0.6 + 0.6 * ripple) + 1.6
light = light * (1 - ground) + water * ground
light += 26 * np.exp(-((y - HORIZON - 1) / 1.3) ** 2) * np.exp(-(across / 420) ** 2)
sky_part *= 1 - ground

TONES = (0.85, 0.95, 1.13)              # a cool grey
rgb = np.stack([light * tone for tone in TONES], axis=2)
rgb *= smooth((H - y) / 90)[:, :, None] * 0.85 + 0.15
rgb += ((rng.random((H, W)) - 0.5) * (light > 0.6))[:, :, None]      # hides the steps of the gradients
# Owner, 2026-12-20: no valley and no light. Black, easing into a dark grey only towards the foot; the stars stay on
# top (below). The landscape above is still computed for sky_part, which keeps stars off the lower half.
STARS = 1.45
# Owner, 2026-12-21: very dark, with a subtle light only around the car (its picture sits about x 960, y 585):
# a low, wide pool of cold light on the floor, and a faint floor line fading out to the sides.
CAR_X, CAR_Y = 960, 600
pool = np.exp(-(((x - CAR_X) / 560) ** 2 + ((y - CAR_Y) / 150) ** 2) * 1.6)
floor = np.exp(-((y - 660) / 55) ** 2) * np.exp(-((x - CAR_X) / 900) ** 2) * 0.45
fade = np.clip(pool + floor, 0, 1)
LIGHT = (10, 15, 28)                # the brightest it gets, right under the car
rgb = np.stack([fade * tone for tone in LIGHT], axis=2)
rgb += ((rng.random((H, W)) - 0.5) * (fade > 0.02))[:, :, None]     # dither: no bands in the gradient


def save(pixels):
    return Image.fromarray(np.clip(np.rint(pixels), 0, 255).astype("uint8"))


(root / "assets").mkdir(exist_ok=True)
save(rgb).save(root / "assets/sky.webp", quality=88, method=6)


def alpha_webp(alpha):
    pixels = np.full((*alpha.shape, 4), 255, "uint8")
    pixels[..., 3] = np.clip(np.rint(alpha * 255), 0, 255)
    data = io.BytesIO()
    Image.fromarray(pixels, "RGBA").save(data, "WEBP", quality=60, alpha_quality=82, method=6)
    return data.getvalue()


def mask(selector, alpha):
    value = "url(data:image/webp;base64," + base64.b64encode(alpha_webp(alpha)).decode() + ")"
    return f"{selector}{{-webkit-mask-image:{value};mask-image:{value}}}\n"


# Stars: dense at the top, thinning out towards the horizon.
SH = 340
stars = np.zeros((SH, W))
sy = np.mgrid[0:SH, 0:W][0]
for size, count, peak in ((1, 720, 130), (2, 230, 205), (3, 46, 255)):
    layer = Image.new("L", (W * S, SH * S))
    draw = ImageDraw.Draw(layer)
    for _ in range(count):
        px, py = rng.uniform(6, W - 6), 56 + 280 * rng.beta(1.0, 1.7)
        radius, tone = size * 0.55 * S, int(peak * rng.uniform(0.35, 1))
        draw.ellipse((px * S - radius, py * S - radius, px * S + radius, py * S + radius), fill=tone)
    layer = layer.resize((W, SH), Image.LANCZOS)
    stars += np.asarray(layer, dtype=float)
    if size == 3:
        stars += np.asarray(layer.filter(ImageFilter.GaussianBlur(3)), dtype=float) * 1.4
# The wallpaper keeps its stars still, and none where the page leaves an opening for the car's own drawing.
still = np.zeros((H, W))
still[:SH] = stars * smooth((sy - 10) / 40) * smooth((SH - sy) / 120)
still *= sky_part * smooth((np.hypot((x - CX) / 262, (y - 540) / 290) - 1) / 0.15)
save(rgb + STARS * still[:, :, None]).save(root / "car-bg.png", optimize=True)

# Light inside a wing, for the right side: distance 170..890 from the middle, y 120..380.
MW, MH = 720, 260
my, mx = np.mgrid[0:MH, 0:MW].astype(float)
t = mx / MW
foot = 240 + 98 * t - 120               # foot() in rr-gauges.js
rise = 46 + 86 * t                      # how high the cloud stands

up = (foot - my) / rise
near = smooth(mx / 60)
css = ""
for name in (".c-cloud.is-a", ".c-cloud.is-b"):
    # Tall shafts and soft puffs.
    cloud = 0.44 * noise(15, 2, MW, MH) + 0.34 * noise(26, 7, MW, MH) + 0.22 * noise(60, 20, MW, MH)
    cloud = np.clip((cloud - 0.30) / 0.42, 0, 1)
    body = np.where(up >= 0, np.exp(-(np.clip(up, 0, None) * 1.55) ** 1.5) * (0.30 + 0.70 * cloud) * smooth((1.5 - up) / 0.7), 0)
    below = np.where(up < 0, 0.34 * smooth(1 + (foot - my) / (9 + 20 * t)), 0)        # on the floor
    css += mask(name, (body * (0.62 + 0.38 * t) + below) * near)
edge = np.exp(-np.abs(foot - my) / (1.3 + 1.6 * t)) + 0.55 * np.exp(-np.clip(foot - my, 0, None) / (5 + 13 * t)) * (my <= foot)
dust = np.zeros((MH, MW))
for _ in range(430):
    dx = int(rng.uniform(30, MW - 3))
    dy = int(foot[0, dx] - rise[0, dx] * rng.beta(2.0, 1.8) * 1.05)
    dust[dy, dx] = max(dust[dy, dx], rng.uniform(0.25, 0.95))
    if rng.random() < 0.2:
        dust[dy:dy + 2, dx:dx + 2] = 0.8
css += mask(".c-edge", np.clip(edge * smooth(mx / 150) + dust * 0.8, 0, 1))

# Light gathered at the bottom of the orb's two rings, thinning out up both sides. 340 x 340, as in index.html.
oy, ox = np.mgrid[0:340, 0:340].astype(float) + 0.5
halo, crest = np.zeros((340, 340)), np.zeros((340, 340))
for radius, centre_y, strength in ((112, 170, 1.0), (140, 178, 0.9)):
    dx, dy = ox - 170, oy - centre_y
    away, angle = np.hypot(dx, dy) - radius, np.abs(np.arctan2(dx, dy))       # 0 at the bottom
    spread = 0.72 * np.exp(-(angle / 0.62) ** 2) + 0.28 * np.exp(-(angle / 1.5) ** 2)
    soft = np.where(away < 0, np.exp(-np.abs(away) / 11), np.exp(-np.abs(away) / 6))
    halo = np.maximum(halo, strength * 0.8 * soft * spread)
    width = 0.75 + 1.7 * np.exp(-(angle / 0.55) ** 2)                         # the line swells towards the middle
    line = np.exp(-(away / width) ** 2)
    crest = np.maximum(crest, strength * line * (0.62 * np.exp(-(angle / 0.5) ** 2) + 0.38 * np.exp(-(angle / 1.25) ** 2)))
border = smooth((168 - np.hypot(ox - 170, oy - 170)) / 8)
css += mask(".c-orb-glow", halo * border) + mask(".c-orb-crest", crest)

# Over a map (.c-horizon): the sky gives way slowly around the wings and the map lies below it like the ground, from
# side to side, a little darker behind the menu (the foot is .c-shade in rr.css). One picture, so no edge shows.
hy, hx = np.mgrid[0:360, 0:640].astype(float)
hy, hx = hy * 2 + 1, hx * 3 + 1.5
aside = np.abs(hx - CX)
line = 214 + 0.1361 * np.hypot(aside, 110)
sky_above = 1 - smooth((hy - line + 97) / 260)       # half way just under the numbers
borders = 0.55 * (1 - smooth(np.minimum(hx, W - hx) / 150))
menu = 0.8 * np.exp(-(((hx - 1625) / 340) ** 2 + ((hy - 505) / 180) ** 2) ** 1.25)      # wide and weak: no patch to be seen
# The car lights READY and ESP there, in thin green.
for lx, ly, rx, ry in ((290, 346, 110, 46), (380, 490, 74, 58)):
    borders = 1 - (1 - borders) * (1 - 0.62 * np.exp(-((hx - lx) / rx) ** 2 - ((hy - ly) / ry) ** 2))
ground = 1 - (1 - sky_above) * (1 - borders)
full = 1 - (1 - ground) * (1 - menu)
hole = smooth((np.hypot(hx - 1633, hy - 421) - 212) / 10)
beside = 1 - (1 - ground) * (1 - smooth((hx - 1300) / 190))
css += mask(".c-horizon", full) + mask(".card-native .c-horizon", beside * hole)
css += mask(".is-warning .c-horizon", ground * smooth((1402 - hx) / 60))
(root / "assets/mist.css").write_text(css, "utf8", newline="\n")
