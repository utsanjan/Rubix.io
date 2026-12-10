"""Play Store slides, feature graphic and README previews for Rubix.io, in the app's Material You blue palette.

Usage:
    python3 tools/make_store_slides.py RAW_DIR

RAW_DIR holds 1440x3120 phone screenshots (status bar in demo mode: 12:00, full battery):
    solve.png   3x3 mid-solve, timer running        picker.png  Cubes & challenges sheet open
    stats.png   Statistics with some solves          daily.png   daily challenge, ready to play
    dark.png    any cube in the dark theme
and hero_cube.png, a transparent render of the 3x3 from puzzle.html (headless Chrome,
--default-background-color=00000000 --force-device-scale-factor=3).

Writes docs/playstore/slide-N.png (1080x1920), docs/playstore/feature-graphic.png (1024x500)
and docs/screenshots/slide-N.webp (small copies for the README).
"""
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = os.path.join(ROOT, 'app/src/main/res/font/google_sans_flex_variable.ttf')
STORE = os.path.join(ROOT, 'docs/playstore')
README = os.path.join(ROOT, 'docs/screenshots')

# The app's palette (res/values/colors.xml)
PRIMARY = (0x3A, 0x5B, 0xA9)
ON_PRIMARY_CONTAINER = (0x00, 0x19, 0x46)
ON_SURFACE_VARIANT = (0x44, 0x46, 0x4F)
INVERSE_PRIMARY = (0xB1, 0xC5, 0xFF)
# One tonal blue per slide, all from the same family as primaryContainer #D9E2FF.
TONES = [(0xD9, 0xE2, 0xFF), (0xE3, 0xE8, 0xFB), (0xCF, 0xDB, 0xFF), (0xDC, 0xE2, 0xF9), (0xD4, 0xDF, 0xFF), (0xE6, 0xEB, 0xFF)]

W, H = 1080, 1920


def font(size, weight):
    f = ImageFont.truetype(FONT, size)
    f.set_variation_by_axes([weight])
    return f


def shade(c, k):
    """Darker (k < 1) or lighter (k > 1, towards white) version of colour c."""
    if k < 1:
        return tuple(round(v * k) for v in c)
    return tuple(round(v + (255 - v) * (k - 1)) for v in c)


def mask_from(draw_fn, size, ss=4):
    m = Image.new('L', (size[0] * ss, size[1] * ss), 0)
    draw_fn(ImageDraw.Draw(m), ss)
    return m.resize(size, Image.LANCZOS)


def blob(img, cx, cy, r, color, lobes=0, depth=0.0, rot=0.0):
    """A Material 3 Expressive style shape: a circle with soft lobes (scallop, flower, clover)."""
    def draw(d, ss):
        pts = []
        for i in range(360):
            t = math.radians(i)
            rr = r * (1 + depth * math.cos(lobes * (t + rot))) if lobes else r
            pts.append(((cx + rr * math.cos(t)) * ss, (cy + rr * math.sin(t)) * ss))
        d.polygon(pts, fill=255)
    m = mask_from(draw, img.size)
    img.paste(Image.new('RGB', img.size, color), (0, 0), m)


def pill(img, cx, cy, w, h, angle, color):
    layer = Image.new('L', (int(w) * 4, int(h) * 4), 0)
    ImageDraw.Draw(layer).rounded_rectangle([0, 0, layer.width - 1, layer.height - 1], radius=layer.height // 2, fill=255)
    layer = layer.rotate(angle, resample=Image.BICUBIC, expand=True)
    layer = layer.resize((layer.width // 4, layer.height // 4), Image.LANCZOS)
    img.paste(Image.new('RGB', layer.size, color), (int(cx - layer.width / 2), int(cy - layer.height / 2)), layer)


def clean(shot):
    """Paints out a stray emulator status icon left of the battery."""
    shot = shot.convert('RGB')
    bg = shot.getpixel((1150, 72))
    ImageDraw.Draw(shot).rectangle([1180, 28, 1296, 118], fill=bg)
    return shot


def rounded(img, radius):
    m = mask_from(lambda d, ss: d.rounded_rectangle([0, 0, img.width * ss - 1, img.height * ss - 1], radius=radius * ss, fill=255), img.size)
    out = Image.new('RGBA', img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), m)
    return out


def phone(shot, screen_w):
    """A current Pixel-style phone: thin dark bezel, rounded corners, hole-punch camera."""
    shot = clean(shot)
    screen_h = round(screen_w * shot.height / shot.width)
    shot = shot.resize((screen_w, screen_h), Image.LANCZOS)
    bezel = round(screen_w * 0.028)
    fw, fh = screen_w + 2 * bezel, screen_h + 2 * bezel
    r_out = round(screen_w * 0.12)
    body = Image.new('RGBA', (fw + 8, fh), (0, 0, 0, 0))
    frame = rounded(Image.new('RGB', (fw, fh), (0x1B, 0x1C, 0x20)), r_out)
    rim = rounded(Image.new('RGB', (fw, fh), (0x45, 0x47, 0x4F)), r_out)
    # buttons on the right edge
    bd = ImageDraw.Draw(body)
    bd.rounded_rectangle([fw - 4, fh * 0.20, fw + 6, fh * 0.29], radius=4, fill=(0x3A, 0x3C, 0x44))
    bd.rounded_rectangle([fw - 4, fh * 0.33, fw + 6, fh * 0.37], radius=4, fill=(0x3A, 0x3C, 0x44))
    body.paste(rim, (0, 0), rim)
    inner = rounded(Image.new('RGB', (fw - 6, fh - 6), (0x1B, 0x1C, 0x20)), r_out - 3)
    body.paste(inner, (3, 3), inner)
    scr = rounded(shot, r_out - bezel)
    body.paste(scr, (bezel, bezel), scr)
    cam_r = screen_w * 0.018
    cx, cy = bezel + screen_w / 2, bezel + screen_w * 0.045
    ImageDraw.Draw(body).ellipse([cx - cam_r, cy - cam_r, cx + cam_r, cy + cam_r], fill=(0x0B, 0x0C, 0x10))
    return body


def drop(img, sprite, x, y, blur=34, alpha=0.28, dy=26):
    """Pastes sprite with a soft Material-style shadow."""
    a = sprite.split()[3].point(lambda v: int(v * alpha))
    sh = Image.new('RGBA', sprite.size, ON_PRIMARY_CONTAINER + (0,))
    sh.putalpha(a)
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    layer.paste(sh, (int(x), int(y + dy)), sh)
    layer = layer.filter(ImageFilter.GaussianBlur(blur))
    img.paste(layer, (0, 0), layer)
    img.paste(sprite, (int(x), int(y)), sprite)


def text(img, title, subtitle, x=90, y=130, title_size=84, width=W - 180):
    d = ImageDraw.Draw(img)
    tf, sf = font(title_size, 700), font(42, 400)
    lines = wrap(d, title, tf, width)
    for line in lines:
        d.text((x, y), line, font=tf, fill=ON_PRIMARY_CONTAINER)
        y += round(title_size * 1.12)
    y += 22
    for line in wrap(d, subtitle, sf, width):
        d.text((x, y), line, font=sf, fill=ON_SURFACE_VARIANT)
        y += 56
    return y


def wrap(d, s, f, width):
    """Greedy wrap; when that gives two lines, re-break them evenly, preferring a break after punctuation."""
    out, line = [], ''
    for word in s.split(' '):
        trial = (line + ' ' + word).strip()
        if d.textlength(trial, font=f) <= width or not line:
            line = trial
        else:
            out.append(line)
            line = word
    out.append(line)
    if len(out) != 2:
        return out
    words = s.split(' ')
    splits = []
    for i in range(1, len(words)):
        a, b = ' '.join(words[:i]), ' '.join(words[i:])
        wa, wb = d.textlength(a, font=f), d.textlength(b, font=f)
        if max(wa, wb) <= width:
            splits.append((not a.endswith(('.', ',')), max(wa, wb), [a, b]))
    return min(splits)[2] if splits else out


def slide(n, title, subtitle, draw_visual):
    bg = TONES[(n - 1) % len(TONES)]
    img = Image.new('RGB', (W, H), bg)
    draw_visual(img, bg)
    text(img, title, subtitle)
    return img


def save(img, n):
    img.save(os.path.join(STORE, f'slide-{n}.png'), optimize=True)
    img.resize((540, 960), Image.LANCZOS).save(os.path.join(README, f'slide-{n}.webp'), 'WEBP', quality=88, method=6)


def phone_slide(shot, lobes, depth, rot, extra=None):
    def visual(img, bg):
        blob(img, W / 2, 1230, 470, shade(bg, 0.93), lobes, depth, rot)
        if extra:
            extra(img, bg)
        ph = phone(shot, 600)
        drop(img, ph, (W - ph.width) / 2, H - ph.height - 90)
    return visual


def main(raw):
    os.makedirs(STORE, exist_ok=True)
    os.makedirs(README, exist_ok=True)
    shots = {k: Image.open(os.path.join(raw, k + '.png')) for k in ('solve', 'picker', 'stats', 'daily', 'dark')}
    hero = Image.open(os.path.join(raw, 'hero_cube.png')).convert('RGBA')
    hero = hero.crop(hero.split()[3].point(lambda v: 255 if v > 8 else 0).getbbox())

    # 1. Hero: the cube itself, big.
    def hero_visual(img, bg):
        blob(img, W / 2, 1200, 500, shade(bg, 0.92), 9, 0.07, 0.2)
        pill(img, 860, 640, 260, 110, -35, shade(bg, 0.88))
        blob(img, 190, 1700, 95, shade(bg, 0.88), 4, 0.12, 0.4)
        cube = hero.resize((900, round(900 * hero.height / hero.width)), Image.LANCZOS)
        img.paste(cube, ((W - cube.width) // 2, 1200 - cube.height // 2 + 40), cube)
    save(slide(1, 'The classic doodle cube', 'The 2014 Google Doodle Rubik’s Cube, now with a speed timer.', hero_visual), 1)

    save(slide(2, 'A timer that keeps up', 'Starts on your first move. Stops the moment it’s solved.',
               phone_slide(shots['solve'], 12, 0.045, 0.0)), 2)
    save(slide(3, 'Six cubes. Five challenges.', 'From 2×2 to 7×7, all played the doodle way.',
               phone_slide(shots['picker'], 4, 0.14, 0.4,
                           extra=lambda img, bg: pill(img, 880, 880, 300, 120, 40, shade(bg, 0.88)))), 3)
    save(slide(4, 'Watch yourself get faster', 'Best time, average of 5 and 12, and every solve.',
               phone_slide(shots['stats'], 8, 0.08, 0.1)), 4)
    save(slide(5, 'A new challenge every day', 'The same scramble for everyone, every day.',
               phone_slide(shots['daily'], 6, 0.10, 0.0,
                           extra=lambda img, bg: blob(img, 170, 900, 85, shade(bg, 0.88), 0, 0))), 5)

    # 6. Light and dark side by side.
    def themes(img, bg):
        blob(img, W / 2, 1230, 480, shade(bg, 0.93), 9, 0.07, 0.3)
        light, dark = phone(shots['solve'], 520), phone(shots['dark'], 520)
        drop(img, light, 60, H - light.height - 150)
        drop(img, dark, W - dark.width - 60, H - dark.height - 40)
    save(slide(6, 'Light or dark. Always offline.', 'No ads, no accounts, nothing to sign in to.', themes), 6)

    # Feature graphic, 1024x500.
    fg = Image.new('RGB', (1024, 500), TONES[0])
    blob(fg, 800, 250, 260, shade(TONES[0], 0.92), 9, 0.07, 0.2)
    blob(fg, 90, 470, 70, shade(TONES[0], 0.88), 4, 0.12, 0.4)
    cube = hero.resize((round(380 * hero.width / hero.height), 380), Image.LANCZOS)
    # Centre the cube itself, not its soft shadow: measure only the solid pixels.
    l, t, r, b = cube.split()[3].point(lambda v: 255 if v > 200 else 0).getbbox()
    fg.paste(cube, (790 - (l + r) // 2, 250 - (t + b) // 2), cube)
    icon = Image.open(os.path.join(ROOT, 'docs/icon.png')).convert('RGBA').resize((96, 96), Image.LANCZOS)
    icon = rounded(icon, 24)
    fg.paste(icon, (70, 120), icon)
    d = ImageDraw.Draw(fg)
    d.text((70, 236), 'Rubix.io', font=font(80, 700), fill=ON_PRIMARY_CONTAINER)
    # The tagline spans exactly the width of the title's ink.
    tl, _, tr, tb = d.textbbox((70, 236), 'Rubix.io', font=font(80, 700))
    tagline, size = 'The classic doodle cube, with a speed timer.', 40.0
    while d.textlength(tagline, font=font(size, 400)) > tr - tl:
        size -= 0.25
    # 10px of clear space between the title's ink and the tagline's ink.
    ox, oy, _, _ = d.textbbox((0, 0), tagline, font=font(size, 400))
    d.text((tl - ox, tb + 10 - oy), tagline, font=font(size, 400), fill=ON_SURFACE_VARIANT)
    fg.save(os.path.join(STORE, 'feature-graphic.png'), optimize=True)

    large_screens(shots)


def large_screens(shots):
    """Extra Play Console sizes for large screens: 10:16 folded portrait, 1:1 and 4:3 unfolded."""
    def canvas(w, h, tone, blobs):
        img = Image.new('RGB', (w, h), tone)
        for b in blobs:
            blob(img, *b[:3], shade(tone, b[3]), *b[4:])
        return img

    # 10:16, folded portrait: one phone, like the phone slides.
    w, h = 1200, 1920
    img = canvas(w, h, TONES[1], [(w / 2, 1230, 500, 0.93, 12, 0.045, 0.0)])
    p = phone(shots['solve'], 630)
    drop(img, p, (w - p.width) // 2, h - p.height - 60)
    text(img, 'A timer that keeps up', 'Starts on your first move. Stops the moment it’s solved.', width=w - 180)
    img.save(os.path.join(STORE, 'folded-10x16.png'), optimize=True)

    # 1:1, unfolded: light and dark side by side.
    w = h = 1800
    img = canvas(w, h, TONES[5], [(w / 2, 1150, 720, 0.93, 9, 0.07, 0.3), (1640, 330, 110, 0.88, 4, 0.12, 0.4)])
    light, dark = phone(shots['solve'], 560), phone(shots['dark'], 560)
    drop(img, light, w / 2 - light.width - 40, h - light.height - 70)
    drop(img, dark, w / 2 + 40, h - dark.height - 70)
    text(img, 'Light or dark. Always offline.', 'No ads, no accounts, nothing to sign in to.', x=120, y=120, width=w - 240)
    img.save(os.path.join(STORE, 'unfolded-1x1.png'), optimize=True)

    # 4:3, unfolded: solve, cubes and challenges, statistics.
    w, h = 2048, 1536
    img = canvas(w, h, TONES[0], [(w / 2, 1000, 760, 0.93, 9, 0.07, 0.2), (150, 1420, 120, 0.88, 4, 0.12, 0.4)])
    phones = [phone(shots[k], 500) for k in ('solve', 'picker', 'stats')]
    gap = 90
    x = (w - sum(q.width for q in phones) - gap * 2) // 2
    for q in phones:
        drop(img, q, x, h - q.height - 50)
        x += q.width + gap
    text(img, 'Six cubes. Five challenges.', 'From 2×2 to 7×7, all played the doodle way.', x=140, y=110, width=w - 280)
    img.save(os.path.join(STORE, 'unfolded-4x3.png'), optimize=True)


if __name__ == '__main__':
    main(sys.argv[1])
