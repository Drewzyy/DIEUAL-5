"""Food review photo post (Drew's format, 2026-12-25). 1080x1920 slides, food-review blue, text inside TikTok safe zone
(x 60-940, y 230-1250). usage: python3 make_review.py review.json OUTDIR"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H = 1080, 1920
BLUE = (30, 96, 235)   # deep blue (Drew 12-26)
FD = Path(sys.argv[3]) if len(sys.argv) > 3 else Path("/tmp/claude-0/s/090957995124/scratchpad/fonts")
FONTS = Path(__file__).parent / "fonts"
def font(size, wght=700, italic=False):
    """Slide text: Inter Bold, a free Helvetica-Bold lookalike (Drew 12-26: easy to read)."""
    f = ImageFont.truetype(str(FONTS / "Familjen.ttf"), size); f.set_variation_by_axes([700]); return f   # free stand-in for "Also Sans" (paid, Marvadesign)
def cover_font(size, wght=900):
    """Cover: Archivo at max width + black weight, closest free match to the "PRINT READABILITY" poster type."""
    f = ImageFont.truetype(str(FONTS / "Archivo.ttf"), size); f.set_variation_by_axes([wght, 125]); return f

from PIL import ImageEnhance, ImageOps
def enhance(im):
    """Light food-photo grade: lift contrast a touch, richer colour, slightly warm, crisp. Kept subtle so it still looks real."""
    im = ImageOps.autocontrast(im, cutoff=0.5, preserve_tone=True)
    im = ImageEnhance.Color(im).enhance(1.18); im = ImageEnhance.Contrast(im).enhance(1.06); im = ImageEnhance.Brightness(im).enhance(1.03)
    r, g, b = im.split(); r = r.point(lambda v: min(255, v * 1.03)); b = b.point(lambda v: v * 0.97)
    im = Image.merge("RGB", (r, g, b))
    return im.filter(ImageFilter.UnsharpMask(radius=2, percent=60, threshold=3))
def cover(path, offset=None, dy=0):
    """dy > 0: zoom in slightly and show the top of the photo, so the food sits lower and real table space opens above it.
    No blurred bands: every pixel is the actual photo."""
    im = Image.open(path).convert("RGB"); s = max(W / im.width, (H + dy) / im.height)   # no grading: original quality (Drew 12-26)
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    ox = (im.width - W) // 2 if offset is None else min(offset, im.width - W)
    oy = 0 if dy else (im.height - H) // 2
    return im.crop((ox, oy, ox + W, oy + H))

def fit(path):   # whole image visible, blurred copy behind (menus, map)
    bg = cover(path).filter(ImageFilter.GaussianBlur(40)); bg = Image.blend(bg, Image.new("RGB", (W, H)), 0.35)
    im = Image.open(path).convert("RGB"); s = min(W / im.width, H / im.height)
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    bg.paste(im, ((W - im.width) // 2, (H - im.height) // 2)); return bg

def wrap(d, txt, f, w):
    out, line = [], ""
    for word in txt.split():
        t = (line + " " + word).strip()
        if d.textlength(t, font=f) <= w: line = t
        else: out.append(line); line = word
    return out + [line]

import numpy as np
TAKEN = []   # label rects already placed on the current slide
def busy_map(img):
    """How busy each pixel is: edges + colour texture, blurred. Food, plates, signs = high. Bare table/wall/sky = low."""
    g = img.convert("L"); e = np.asarray(g.filter(ImageFilter.FIND_EDGES).filter(ImageFilter.GaussianBlur(6)), float)
    sm = np.asarray(img.filter(ImageFilter.GaussianBlur(10)), float); tex = np.abs(np.asarray(img, float) - sm).mean(2)
    b = e + tex; return np.pad(b.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
def find_spot(ii, w, h, near, radius=260):
    """Emptiest w x h box inside the TikTok safe box (x 60-940, y 230-1250), close to `near` (the dish)."""
    best = None
    for y in range(230, 1250 - h + 1, 15):
        for x in range(60, 940 - w + 1, 15):
            cx, cy = x + w / 2, y + h / 2; dist = ((cx - near[0]) ** 2 + (cy - near[1]) ** 2) ** .5
            if dist > radius: continue
            if any(x < X2 + 20 and x + w > X1 - 20 and y < Y2 + 20 and y + h > Y1 - 20 for X1, Y1, X2, Y2 in TAKEN): continue
            m = (ii[y + h, x + w] - ii[y, x + w] - ii[y + h, x] + ii[y, x]) / (w * h)
            c = m + dist * 0.01
            if best is None or c < best[0]: best = (c, x, y)
    return best
def block(img, x, y, w, entries, panel=False, scale=1.0, auto=True):   # no backing bubble (Drew 12-25)
    """entries: list of (title, [bullets]). Draws a soft dark panel then blue text. Returns bottom y."""
    d = ImageDraw.Draw(img); scale *= 1.7; ft, fb = font(round(52 * scale), 700), font(round(38 * scale), 500)
    TH, BH, GAP = round(64 * scale), round(50 * scale), round(26 * scale)
    lines = []
    for i, (t, bl) in enumerate(entries):
        if i: lines.append(("gap", GAP))
        for l in wrap(d, t, ft, w): lines.append(("t", l))
        for b in bl:
            for j, l in enumerate(wrap(d, b, fb, w - 34)): lines.append(("b", ("- " if j == 0 else "  ") + l))
    hgt = sum(GAP if k == "gap" else (TH if k == "t" else BH) for k, _ in lines)
    tw = int(max(d.textlength(l, font=ft if k == "t" else fb) for k, l in lines if k != "gap")) + 8
    if auto:   # treat (x, y) as a hint near the dish; move to the calmest nearby spot
        ii = busy_map(img); spot = None; r = 260
        while spot is None and r < 2500: spot = find_spot(ii, tw, hgt, (x + tw / 2, y + hgt / 2), r); r += 400
        if spot: _, x, y = spot
    TAKEN.append((x, y, x + tw, y + hgt))
    if panel:
        ov = Image.new("RGBA", (W, H)); ImageDraw.Draw(ov).rounded_rectangle((x - 28, y - 24, x + w + 28, y + hgt + 20), 30, fill=(10, 14, 22, 150))
        img.paste(Image.alpha_composite(img.convert("RGBA"), ov).convert("RGB"))
        d = ImageDraw.Draw(img)
    cy = y
    for k, l in lines:
        if k == "gap": cy += GAP; continue
        f = ft if k == "t" else fb
        sh = Image.new("RGBA", (W, H)); ImageDraw.Draw(sh).text((x, cy + 2), l, font=f, fill=(0, 0, 0, 200), stroke_width=4, stroke_fill=(0, 0, 0, 200))
        img.paste(Image.alpha_composite(img.convert("RGBA"), sh.filter(ImageFilter.GaussianBlur(4))).convert("RGB")); d = ImageDraw.Draw(img)
        d.text((x, cy), l, font=f, fill=(255, 255, 255), stroke_width=5 if k == "t" else 4, stroke_fill=(0, 0, 0))
        cy += TH if k == "t" else BH
    return cy

def title(img, txt, y, size=120):
    d = ImageDraw.Draw(img); f = font(size, 700, True)
    while d.textlength(txt, font=f) > 860: size -= 6; f = font(size, 700, True)
    d.text((W / 2 + 3, y + 4), txt, font=f, anchor="ma", fill=(0, 0, 0)); d.text((W / 2, y), txt, font=f, anchor="ma", fill=BLUE)

R = json.load(open(sys.argv[1])); out = Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
n = 0
def save(img):
    global n; n += 1; img.save(out / f"{n:02d}.jpg", quality=98, subsampling=0)

# 1 cover
c = R["cover"]; img = cover(c["photo"], c.get("offset"))
# bottom-right of the TikTok safe box (x<=940, y<=1250), clear of the storefront sign
d = ImageDraw.Draw(img)
def shtext(xy, t, f, fill):
    sh = Image.new("RGBA", (W, H)); ImageDraw.Draw(sh).text(xy, t, font=f, anchor="rs", fill=(0, 0, 0, 210), stroke_width=5, stroke_fill=(0, 0, 0, 210))
    img.paste(Image.alpha_composite(img.convert("RGBA"), sh.filter(ImageFilter.GaussianBlur(5))).convert("RGB"))
    ImageDraw.Draw(img).text(xy, t, font=f, anchor="rs", fill=fill, stroke_width=max(5, f.size // 16), stroke_fill=(255, 255, 255))
# sized to fill the dead space under the sign (Drew 12-25): name stretched to ~880 px wide
# cover text: all blue, bottom-right of the TikTok safe box so buttons/caption don't block it (Drew 12-26)
# cover (Drew 12-26): no place name (the sign already says it). Rating alone, big, in the sky top-right inside
# the TikTok safe box; day/wait/price small at bottom right.
rs = 400; rf = cover_font(rs)
while ImageDraw.Draw(img).textlength(f"{R['rating']}/10", font=rf) > 640: rs -= 4; rf = cover_font(rs)
shtext((940, 230 + int(rs * 0.75)), f"{R['rating']}/10", rf, BLUE)
# info lines split short so each can be big (Drew 12-26: bigger, easier to see)
info = [p.strip() for p in c["when"].split("·")] + [p.strip() for p in R.get("price", "").split("·") if p.strip()]
small = cover_font(84, 900)
for i, t in enumerate(reversed(info)): shtext((940, 1248 - i * 92), t, small, BLUE)
save(img)
# dishes
for s in R["dishes"]:
    img = cover(s["photo"], s.get("offset"), s.get("dy", 0)); TAKEN.clear()
    for b in s.get("blocks", [s]):
        block(img, b["x"], b["y"], b["w"], [(f"{e['name']} ({e['score']}/10)", e["notes"]) for e in b["items"]], scale=b.get("scale", 1.0), auto=b.get("auto", True))
    save(img)
# service + ambiance
s = R["service"]; img = cover(s["photo"], s.get("offset"))
block(img, 100, 300, 840, [("service", s["service"]), ("ambiance", s["ambiance"])]); save(img)
# menu
for m in R["menu"]:
    img = fit(m); save(img)
# map + verdict
v = R["verdict"]   # map fills the whole slide (no black bars, Drew 12-26); verdict goes in its calmest area
img = cover(v["map"]); TAKEN.clear()
block(img, 60, 240, 540, [(v["headline"], v["notes"])], scale=0.75, auto=False)   # dark empty blocks above Engineer Rd, clear of the pin
save(img)
# final verdict scale (Drew 12-26): X guy = no, 67 = maybe, thumbs up = for sure. Picked row full colour, others faded.
if R.get("final"):
    # full-bleed: three photo columns fill the slide under the title; short labels at each column top (inside safe box)
    F = R["final"]; img = Image.new("RGB", (W, H), BLUE); d = ImageDraw.Draw(img)
    d.text((W / 2, 240), "FINAL VERDICT", font=cover_font(96), anchor="mt", fill=(255, 255, 255))
    d.text((W / 2, 350), "coming back?", font=font(56), anchor="mt", fill=(255, 255, 255))
    top = 440; cw = W // 3
    for i, (key, path, label) in enumerate(F["rows"]):
        x = i * cw; im = Image.open(path).convert("RGB"); hh = H - top
        if key == "yes":   # emoji has a white background: show it whole on white so it reads as a thumbs up
            e = im.resize((cw, round(im.height * cw / im.width)), Image.LANCZOS); im = Image.new("RGB", (cw, hh), (255, 255, 255)); im.paste(e, (0, (hh - e.height) // 2))
        sc = max(cw / im.width, hh / im.height); im = im.resize((round(im.width * sc), round(im.height * sc)), Image.LANCZOS)
        fx = {"yes": 0.22}.get(key, 0.5); ox = int((im.width - cw) * fx); im = im.crop((ox, 0, ox + cw, hh))   # emoji: frame the thumb
        on = key == F["pick"]
        if not on: im = Image.blend(ImageOps.grayscale(im).convert("RGB"), Image.new("RGB", im.size, (255, 255, 255)), 0.4)
        img.paste(im, (x, top)); d = ImageDraw.Draw(img)
        lf = cover_font(62, 900); lines = label.split()
        for j, t in enumerate(lines):
            ty = top + 30 + j * 72; tx = min(x + cw / 2, 940 - d.textlength(t, font=lf) / 2)
            d.text((tx, ty), t, font=lf, anchor="mt", fill=BLUE if on else (240, 240, 240), stroke_width=6, stroke_fill=(255, 255, 255) if on else (50, 50, 50))
        if on: d.rectangle((x, top, x + cw - 1, H - 1), outline=(255, 255, 255), width=12)
    save(img)
print("wrote", n, "slides to", out)
