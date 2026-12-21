# Draws the app icon as a 1024 px PNG; `npx tauri icon` then writes every
# size Tauri needs.
#   python3 scripts/make-icon.py app-icon.png
#   npx tauri icon app-icon.png -o src-tauri/icons
#   python3 scripts/make-icon.py small.png --small   (taskbar sizes, see below)
#   python3 scripts/make-icon.py --ico src-tauri/icons app-icon.png small.png
#
# Winky: a white tile filling the icon, and the terminal prompt ">_" as a
# winking face in a cyan-to-violet gradient.
import sys
# --small: the taskbar and title-bar sizes (16-48 px): a bigger, bolder face
# with no glow, which would only blur at that size.
SMALL = '--small' in sys.argv
from PIL import Image, ImageChops, ImageDraw, ImageFilter

if '--ico' in sys.argv:
    # Rebuild icon.ico and the small PNGs: 16-48 px from the small drawing.
    out, big, small = [a for a in sys.argv[1:] if a != '--ico']
    big, small = Image.open(big).convert('RGBA'), Image.open(small).convert('RGBA')
    pick = lambda n: (small if n <= 48 else big).resize((n, n), Image.LANCZOS)
    pick(32).save(f'{out}/32x32.png')
    pick(256).save(f'{out}/icon.ico', sizes=[(n, n) for n in (16, 20, 24, 32, 40, 48, 64, 256)],
                   append_images=[pick(n) for n in (16, 20, 24, 32, 40, 48, 64)])
    sys.exit()

S = 4  # supersampling
W = 1024 * S
U = lambda v: int(v * S)

# The face: cyan, then mostly blue, with violet only at the bottom right.
FACE_STOPS = [(0.0, (34, 211, 238)), (0.35, (14, 165, 233)), (0.78, (59, 110, 246)), (1.0, (124, 58, 237))]
TILE_C0 = (255, 255, 255)  # white, a touch cooler toward the bottom right
TILE_C1 = (232, 234, 246)
TILE = (24, 24, 1000, 1000)
RADIUS = 220
# The face is drawn in its original 1024 grid and scaled up by K around its
# centre, so it fills the tile and reads at taskbar size.
K = 1.38 if SMALL else 1.32
BOLD = 1.3 if SMALL else 1.0
FC = (500, 570)
F = lambda x, y: ((x - FC[0]) * K + 512, (y - FC[1]) * K + 500)


def lerp(a, b, t):
    return tuple(int(x + (y - x) * t) for x, y in zip(a, b))


def diagonal(c0, c1):
    """A gradient from c0 (top left) to c1 (bottom right)."""
    small = Image.new('RGB', (64, 64))
    for y in range(64):
        for x in range(64):
            small.putpixel((x, y), lerp(c0, c1, (x + y) / 126))
    return small.resize((W, W), Image.BICUBIC).convert('RGBA')


def stops_at(t):
    for (t0, c0), (t1, c1) in zip(FACE_STOPS, FACE_STOPS[1:]):
        if t <= t1:
            return lerp(c0, c1, (t - t0) / (t1 - t0))
    return FACE_STOPS[-1][1]


def diagonal_stops(w, h):
    small = Image.new('RGB', (64, 64))
    for y in range(64):
        for x in range(64):
            small.putpixel((x, y), stops_at((x + y) / 126))
    return small.resize((w, h), Image.BICUBIC).convert('RGBA')


def tile_mask():
    m = Image.new('L', (W, W), 0)
    ImageDraw.Draw(m).rounded_rectangle([U(v) for v in TILE], U(RADIUS), fill=255)
    return m


img = Image.new('RGBA', (W, W), (0, 0, 0, 0))
mask = tile_mask()

# The tile: white, filling the icon as taskbar icons do, with a soft sheen
# across its top.
tile = diagonal(TILE_C0, TILE_C1)
tile.putalpha(mask)
img.alpha_composite(tile)
sheen = Image.new('L', (W, W), 0)
ImageDraw.Draw(sheen).ellipse((U(-200), U(-620), U(1224), U(430)), fill=46)
light = Image.new('RGBA', (W, W), (255, 255, 255, 0))
light.putalpha(ImageChops.multiply(sheen.filter(ImageFilter.GaussianBlur(U(110))), mask))
img.alpha_composite(light)

# The prompt ">_" as a winking face: ">" is the closed (winking) eye, a
# round open eye beside it, and "_" curls up at the end into a smirk.
glyph = Image.new('L', (W, W), 0)
g = ImageDraw.Draw(glyph)


def dot(x, y, r):
    x, y = F(x, y)
    r *= K
    g.ellipse((U(x - r), U(y - r), U(x + r), U(y + r)), fill=255)


# ">" — the winking eye.
chev = [(255, 365), (425, 475), (255, 585)]
g.line([(U(a), U(b)) for a, b in (F(x, y) for x, y in chev)], fill=255, width=U(74 * K * BOLD), joint='curve')
for x, y in (chev[0], chev[2]):
    dot(x, y, 37 * BOLD)
# The open eye.
dot(665, 475, 78 * (1.15 if SMALL else 1))
# "_" — the cursor, turning up at the right into a smirk: a straight bar,
# then a smooth curve (a quadratic Bezier), drawn as round-capped strokes.
def stroke(points, width):
    pts = [(U(a), U(b)) for a, b in (F(x, y) for x, y in points)]
    g.line(pts, fill=255, width=U(width * K * BOLD), joint='curve')
    for x, y in points:
        dot(x, y, width * BOLD / 2)


def bezier(*pts, n=48):
    """Points along a Bezier curve through control points `pts`."""
    out = []
    for i in range(n + 1):
        t = i / n
        p = list(pts)
        while len(p) > 1:
            p = [((1 - t) * a[0] + t * b[0], (1 - t) * a[1] + t * b[1]) for a, b in zip(p, p[1:])]
        out.append(p[0])
    return out


MOUTH = {
    'old': [(330, 745)] + bezier((560, 745), (700, 745), (748, 672)),
    'a': bezier((350, 705), (520, 800), (735, 675)),
    'b': bezier((300, 705), (380, 810), (620, 815), (705, 695)),
    'c': bezier((380, 720), (520, 760), (640, 760), (740, 700)),
}
import os
stroke(MOUTH[os.environ.get('MOUTH', 'b')], 74)  # MOUTH=a|b|c|old to compare

# Centre the face in the tile, whatever the shapes above add up to.
box = glyph.getbbox()
glyph = ImageChops.offset(glyph, W // 2 - (box[0] + box[2]) // 2, W // 2 - (box[1] + box[3]) // 2)

# The face in the cyan-to-violet gradient, over a faint shadow.
shadow = Image.new('RGBA', (W, W), (60, 30, 140, 0))
shadow.putalpha(glyph.filter(ImageFilter.GaussianBlur(U(6 if SMALL else 18))).point(lambda a: int(a * (0.12 if SMALL else 0.22))))
img.alpha_composite(shadow, (0, U(4 if SMALL else 12)))
# The gradient spans the face itself, from cyan at its top left to a touch of
# violet at its bottom right.
fb = glyph.getbbox()
face = Image.new('RGBA', (W, W), FACE_STOPS[-1][1] + (255,))
face.paste(diagonal_stops(fb[2] - fb[0], fb[3] - fb[1]), fb[:2])
face.putalpha(glyph)
img.alpha_composite(face)
args = [a for a in sys.argv[1:] if not a.startswith('--')]
img.resize((1024, 1024), Image.LANCZOS).save(args[0] if args else 'app-icon.png')
