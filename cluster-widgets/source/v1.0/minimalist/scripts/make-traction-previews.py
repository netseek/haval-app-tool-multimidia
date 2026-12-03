"""Render the animated previews the settings dialog shows for traction_icon_style.

Output: src/assets/previews/traction-{none,car,text,4x4}.webp (animated WebP, looped).
inline.js copies them next to theme.xml, which lists them in <optionImages>.

The drawing mirrors powerFlowIcon.js (same 86x34 geometry) and the colours in
night.style.css, with the theme's own Khand Bold for the labels. Run it again
whenever the icon or its colours change:

    python scripts/make-traction-previews.py      (needs Pillow, fonttools, brotli)
"""
import base64
import io
import os
import re

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'src', 'assets', 'previews')

W, H = 240, 96        # output tile image
SS = 4                # supersampling
SCALE = 2.5           # icon units -> output px (86x34 -> 215x85)

ACTIVE = (242, 245, 248, 255)
REGEN = (62, 224, 138, 255)
IDLE = (111, 122, 133, 255)
OFF = (42, 49, 56, 255)
SHELL_FILL = (5, 7, 10, 255)

# Geometry from powerFlowIcon.js
VIEW_W, VIEW_H = 86, 34
MID_Y, TYRE_TOP_Y, TYRE_BOTTOM_Y, TYRE_HALF_W = 17, 6, 28, 5
FRONT_AXLE_X, REAR_AXLE_X = 22, 76
ENGINE_W, ENGINE_H = 11, 14
BATTERY_X, BATTERY_Y, BATTERY_W, BATTERY_H, BARS = 34, 7, 30, 20, 4


def khand_bold(size):
    css = open(os.path.join(ROOT, 'src', 'fonts', 'fonts.css'), encoding='utf-8').read()
    for block in re.findall(r'@font-face\s*\{(.*?)\}', css, re.S):
        if 'Khand' in block and 'font-weight: 700' in block:
            data = base64.b64decode(re.search(r"base64,([^')]+)", block).group(1))
            font = TTFont(io.BytesIO(data))
            font.flavor = None
            buf = io.BytesIO()
            font.save(buf)
            buf.seek(0)
            return ImageFont.truetype(buf, size)
    raise SystemExit('Khand 700 not found in fonts.css')


def canvas():
    return Image.new('RGBA', (W * SS, H * SS), (0, 0, 0, 0))


def with_glow(img, colour_layers):
    """Composite each (layer, glow) pair: a blurred copy under the sharp one."""
    out = img
    for layer, glow in colour_layers:
        if glow:
            blurred = layer.filter(ImageFilter.GaussianBlur(3 * SS))
            out = Image.alpha_composite(out, blurred)
        out = Image.alpha_composite(out, layer)
    return out


def finish(img):
    return img.resize((W, H), Image.LANCZOS)


def car_frame(front, rear, engine, lit):
    """front/rear: 'consume' | 'regen' | ''. engine: '' | 'on' | 'regen'."""
    ox = (W - VIEW_W * SCALE) / 2 * SS
    oy = (H - VIEW_H * SCALE) / 2 * SS
    k = SCALE * SS

    def p(x, y):
        return (ox + x * k, oy + y * k)

    base = canvas()
    layers = []
    colour = {'consume': ACTIVE, 'regen': REGEN, '': IDLE}

    for name, axle_x, shaft_to in (('front', FRONT_AXLE_X, BATTERY_X),
                                   ('rear', REAR_AXLE_X, BATTERY_X + BATTERY_W)):
        state = front if name == 'front' else rear
        layer = canvas()
        d = ImageDraw.Draw(layer)
        c = colour[state]
        d.line([p(axle_x, MID_Y), p(shaft_to, MID_Y)], fill=c, width=round(1.8 * k))
        d.line([p(axle_x, TYRE_TOP_Y), p(axle_x, TYRE_BOTTOM_Y)], fill=c, width=round(2 * k))
        for y in (TYRE_TOP_Y, TYRE_BOTTOM_Y):
            d.line([p(axle_x - TYRE_HALF_W, y), p(axle_x + TYRE_HALF_W, y)], fill=c, width=round(3.4 * k))
            r = 1.7 * k  # round caps
            for x in (axle_x - TYRE_HALF_W, axle_x + TYRE_HALF_W):
                cx, cy = p(x, y)
                d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=c)
        layers.append((layer, state == 'regen'))

    eng = canvas()
    d = ImageDraw.Draw(eng)
    ex, ey = FRONT_AXLE_X - ENGINE_W / 2, MID_Y - ENGINE_H / 2
    ecol = {'': OFF, 'on': ACTIVE, 'regen': REGEN}[engine]
    d.rounded_rectangle([p(ex, ey), p(ex + ENGINE_W, ey + ENGINE_H)], radius=1.5 * k, fill=ecol)
    layers.append((eng, engine == 'regen'))

    bat = canvas()
    d = ImageDraw.Draw(bat)
    d.rounded_rectangle([p(BATTERY_X, BATTERY_Y), p(BATTERY_X + BATTERY_W, BATTERY_Y + BATTERY_H)],
                        radius=2 * k, fill=SHELL_FILL, outline=IDLE, width=round(1.4 * k))
    pad_x, pad_y, gap = 3.4, 3.6, 2
    bar_w = (BATTERY_W - pad_x * 2 - gap * (BARS - 1)) / BARS
    for i in range(BARS):
        x = BATTERY_X + pad_x + i * (bar_w + gap)
        d.rounded_rectangle([p(x, BATTERY_Y + pad_y), p(x + bar_w, BATTERY_Y + BATTERY_H - pad_y)],
                            radius=0.8 * k, fill=REGEN if i < lit else OFF)
    layers.append((bat, False))

    return finish(with_glow(base, layers))


def text_frame(text, colour, alpha=255):
    img = canvas()
    if text:
        layer = canvas()
        d = ImageDraw.Draw(layer)
        font = khand_bold(64 * SS)
        # letter-spacing 0.08em, as in the stylesheet
        spacing = 0.08 * 64 * SS
        widths = [d.textlength(ch, font=font) for ch in text]
        total = sum(widths) + spacing * (len(text) - 1)
        x = (W * SS - total) / 2
        top, bottom = font.getbbox('FWD4x')[1], font.getbbox('FWD4x')[3]
        y = (H * SS - (bottom - top)) / 2 - top
        fill = colour[:3] + (alpha,)
        for ch, w in zip(text, widths):
            d.text((x, y), ch, font=font, fill=fill)
            x += w + spacing
        img = with_glow(img, [(layer, colour == REGEN)])
    return finish(img)


def none_frame():
    img = canvas()
    d = ImageDraw.Draw(img)
    cx, cy, r = W * SS / 2, H * SS / 2, 30 * SS
    w = 6 * SS
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=IDLE, width=w)
    off = r * 0.7071
    d.line([(cx - off, cy + off), (cx + off, cy - off)], fill=IDLE, width=w)
    return finish(img)


def save(name, frames):
    """frames: list of (image, ms)."""
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name)
    imgs = [f for f, _ in frames]
    imgs[0].save(path, save_all=True, append_images=imgs[1:], duration=[ms for _, ms in frames],
                 loop=0, lossless=True, method=6)
    print(path, os.path.getsize(path), 'bytes')


if __name__ == '__main__':
    save('traction-none.webp', [(none_frame(), 1000)])
    # Same states the car cycles through on a drive: front only, all-wheel,
    # rear motor only, recovering energy, idle.
    save('traction-car.webp', [
        (car_frame('consume', '', 'on', 3), 1100),
        (car_frame('consume', 'consume', 'on', 3), 1100),
        (car_frame('', 'consume', '', 3), 1100),
        (car_frame('regen', 'regen', '', 4), 1100),
        (car_frame('', '', '', 4), 800),
    ])
    save('traction-text.webp', [
        (text_frame('FWD', ACTIVE), 1100),
        (text_frame('AWD', ACTIVE), 1100),
        (text_frame('RWD', ACTIVE), 1100),
        (text_frame('REG', REGEN), 1100),
        (text_frame('', ACTIVE), 800),
    ])
    # Shown only while both axles drive; the faint frame stands in for "hidden"
    # so the preview button isn't simply blank half the time.
    save('traction-4x4.webp', [
        (text_frame('4x4', ACTIVE, alpha=40), 1200),
        (text_frame('4x4', ACTIVE), 1600),
    ])
