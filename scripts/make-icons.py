#!/usr/bin/env python3
"""
Generates the desktop app icons. Run: python3 scripts/make-icons.py  (needs Pillow)

Why this exists instead of "just point electron-builder at the app icon":

  * v1.0.0 shipped the bare mark (edge-to-edge, no breathing room) and it read
    as a cropped W. The phone icon has the proportion we actually want: the
    mark spans 68.9% of the plate width, centred. That ratio is reproduced
    here so the desktop icon reads at the same weight as the phone icon.
  * macOS expects the artwork inside a rounded rect covering 824/1024 of the
    canvas with transparency around it. That margin is what makes the Dock
    line up — a full-bleed square looks oversized next to every system app.
    Windows applies no mask, so it gets the full canvas.

The mark source (`build/src/mark-plate.png`) is cropped straight out of the
iOS app icon and is deliberately OPAQUE, plate background included. The mark
is a vertical gradient and keying it to transparency leaves a pale halo at the
anti-aliased rim (the same trap documented in tossa's mobile/CLAUDE.md for the
splash asset). Since the destination plate is the identical near-white, an
opaque paste is seamless and keeps the gradient byte-exact.

The small icons use `build/src/icon-mark.png` instead — the flat brand mark on
transparency, copied from tossa `web/src/store/icon-mark.png`. It is only ever
scaled down here, never redrawn.

Outputs:
  build/icon.png                1024²  macOS — transparent margin + rounded plate
  build/icon-win.png            1024²  Windows — full-bleed plate
  build/appx/*.png              Microsoft Store tiles (names fixed by Windows)
  src/assets/trayTemplate*.png  macOS menu bar — black + alpha, the system tints it
  src/assets/tray.ico           Windows taskbar corner
  src/assets/badge.png          Windows taskbar unread dot
  src/assets/mark.png           offline.html
"""

from PIL import Image, ImageDraw, ImageFilter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MARK_PLATE = ROOT / 'build' / 'src' / 'mark-plate.png'
FLAT_MARK = ROOT / 'build' / 'src' / 'icon-mark.png'
ASSETS = ROOT / 'src' / 'assets'
APPX = ROOT / 'build' / 'appx'

SIZE = 1024
PLATE = (254, 253, 253, 255)      # sampled from the iOS icon plate (uniform)
MARK_RATIO = 0.689                # mark width ÷ plate width, matching iOS
MARK_CENTER_Y = 0.5064            # iOS sits the mark a hair above centre
CROP_PAD = 8                      # plate margin baked into mark-plate.png, per side

# macOS: Apple's own icons occupy 824 of a 1024 canvas with a ~185px corner.
MAC_PLATE = 824
MAC_RADIUS = 185


def rounded_plate(size: int, radius: int) -> Image.Image:
    plate = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(plate).rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=PLATE)
    return plate


def place_mark(plate: Image.Image) -> None:
    """Pastes the mark at the iOS proportion, measured on the mark itself."""
    src = Image.open(MARK_PLATE).convert('RGBA')
    # MARK_RATIO refers to the glyph, not the padded crop — scale accordingly.
    glyph_w = src.width - 2 * CROP_PAD
    target_glyph = plate.width * MARK_RATIO
    scale = target_glyph / glyph_w
    resized = src.resize((round(src.width * scale), round(src.height * scale)), Image.LANCZOS)

    x = (plate.width - resized.width) // 2
    y = round(plate.height * MARK_CENTER_Y - resized.height / 2)
    plate.alpha_composite(resized, (x, y))


def build_mac() -> Image.Image:
    canvas = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    off = (SIZE - MAC_PLATE) // 2

    # Soft contact shadow — a near-white plate on a light Dock needs *some*
    # separation or it reads as a floating blob with no edge.
    shadow = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(
        [off, off + 10, off + MAC_PLATE, off + MAC_PLATE + 10],
        radius=MAC_RADIUS, fill=(0, 0, 0, 60))
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(14)))

    plate = rounded_plate(MAC_PLATE, MAC_RADIUS)
    place_mark(plate)
    canvas.alpha_composite(plate, (off, off))
    return canvas


def build_win() -> Image.Image:
    # Windows draws the icon unmasked, so the plate fills the canvas — the same
    # look as the phone icon, which is what "match the app icon" means here.
    plate = rounded_plate(SIZE, 96)
    place_mark(plate)
    return plate


def flat_mark(size: tuple[int, int], width: float) -> Image.Image:
    """The flat mark, `width` px wide, centred on a transparent canvas."""
    src = Image.open(FLAT_MARK).convert('RGBA')
    w = round(width)
    mark = src.resize((w, round(src.height * w / src.width)), Image.LANCZOS)
    canvas = Image.new('RGBA', size, (0, 0, 0, 0))
    canvas.alpha_composite(mark, ((size[0] - mark.width) // 2, (size[1] - mark.height) // 2))
    return canvas


def template(img: Image.Image) -> Image.Image:
    """macOS template image: pure black, shape in the alpha channel only."""
    black = Image.new('RGBA', img.size, (0, 0, 0, 0))
    black.putalpha(img.getchannel('A'))
    return black


def dot(size: int) -> Image.Image:
    big = Image.new('RGBA', (size * 8, size * 8), (0, 0, 0, 0))
    ImageDraw.Draw(big).ellipse([size, size, size * 7, size * 7], fill=(240, 68, 82, 255))
    return big.resize((size, size), Image.LANCZOS)


def tile(width: int, height: int, mark: float) -> Image.Image:
    """Store tile: opaque plate, Windows rounds the corners itself."""
    canvas = Image.new('RGBA', (width, height), PLATE)
    canvas.alpha_composite(flat_mark((width, height), min(width, height) * mark))
    return canvas


def build_small() -> None:
    ASSETS.mkdir(parents=True, exist_ok=True)
    for scale, suffix in ((1, ''), (2, '@2x')):
        template(flat_mark((18 * scale, 18 * scale), 16 * scale)).save(ASSETS / f'trayTemplate{suffix}.png')
    sizes = [16, 20, 24, 32, 40, 48, 64]
    frames = [flat_mark((n, n), n) for n in sizes]
    frames[-1].save(ASSETS / 'tray.ico', sizes=[(n, n) for n in sizes], append_images=frames[:-1])
    dot(32).save(ASSETS / 'badge.png')
    flat_mark((144, 96), 144).save(ASSETS / 'mark.png')


def build_appx(win_icon: Image.Image) -> None:
    APPX.mkdir(parents=True, exist_ok=True)
    for scale in (100, 200):
        suffix = '' if scale == 100 else f'.scale-{scale}'
        px = lambda n: n * scale // 100
        win_icon.resize((px(50), px(50)), Image.LANCZOS).save(APPX / f'StoreLogo{suffix}.png')
        win_icon.resize((px(44), px(44)), Image.LANCZOS).save(APPX / f'Square44x44Logo{suffix}.png')
        tile(px(150), px(150), 0.5).save(APPX / f'Square150x150Logo{suffix}.png')
        tile(px(310), px(150), 0.5).save(APPX / f'Wide310x150Logo{suffix}.png')
    # Taskbar and Start list. "unplated" stops Windows drawing its own square behind the icon.
    for n in (16, 24, 32, 48, 256):
        small = win_icon.resize((n, n), Image.LANCZOS)
        small.save(APPX / f'Square44x44Logo.targetsize-{n}.png')
        small.save(APPX / f'Square44x44Logo.targetsize-{n}_altform-unplated.png')


if __name__ == '__main__':
    build_mac().save(ROOT / 'build' / 'icon.png')
    win = build_win()
    win.save(ROOT / 'build' / 'icon-win.png')
    build_small()
    build_appx(win)
    print('wrote build/icon.png, build/icon-win.png, build/appx/*, src/assets/*')
