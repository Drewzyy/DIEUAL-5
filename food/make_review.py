"""Food review photo post (Drew's format, 2026-12-25). 1080x1920 slides, food-review blue, text inside TikTok safe zone
(x 60-940, y 230-1250). usage: python3 make_review.py review.json OUTDIR"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H = 1080, 1920
BLUE = (125, 196, 255)
FD = Path(sys.argv[3]) if len(sys.argv) > 3 else Path("/tmp/claude-0/s/090957995124/scratchpad/fonts")
def font(size, wght=600, italic=False):
    f = ImageFont.truetype(str(FD / ("Fraunces-Italic.ttf" if italic else "Fraunces.ttf")), size)
    f.set_variation_by_axes([72, wght, 50, 0]); return f

def cover(path, offset=None, dy=0):
    """dy > 0 slides the photo down to open empty space at the top for text (gap filled with a blurred copy)."""
    if dy:
        base = cover(path, offset); bg = base.resize((W, H)).filter(ImageFilter.GaussianBlur(45))
        bg = Image.blend(bg, Image.new("RGB", (W, H)), 0.25); bg.paste(base.crop((0, 0, W, H - dy)), (0, dy))
        # soft edge where the photo starts
        m = Image.new("L", (W, H), 255); ImageDraw.Draw(m).rectangle((0, 0, W, dy), fill=0)
        for k in range(40): ImageDraw.Draw(m).line((0, dy + k, W, dy + k), fill=int(255 * k / 40))
        return Image.composite(bg.copy(), bg, m) if False else bg

    im = Image.open(path).convert("RGB"); s = max(W / im.width, H / im.height)
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    ox = (im.width - W) // 2 if offset is None else min(offset, im.width - W)
    oy = (im.height - H) // 2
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

def block(img, x, y, w, entries, panel=True):
    """entries: list of (title, [bullets]). Draws a soft dark panel then blue text. Returns bottom y."""
    d = ImageDraw.Draw(img); ft, fb = font(52, 650), font(38, 450)
    lines = []
    for i, (t, bl) in enumerate(entries):
        if i: lines.append(("gap", 26))
        for l in wrap(d, t, ft, w): lines.append(("t", l))
        for b in bl:
            for j, l in enumerate(wrap(d, b, fb, w - 34)): lines.append(("b", ("- " if j == 0 else "  ") + l))
    hgt = sum(26 if k == "gap" else (64 if k == "t" else 50) for k, _ in lines)
    if panel:
        ov = Image.new("RGBA", (W, H)); ImageDraw.Draw(ov).rounded_rectangle((x - 28, y - 24, x + w + 28, y + hgt + 20), 30, fill=(10, 14, 22, 150))
        img.paste(Image.alpha_composite(img.convert("RGBA"), ov).convert("RGB"))
        d = ImageDraw.Draw(img)
    cy = y
    for k, l in lines:
        if k == "gap": cy += 26; continue
        f = ft if k == "t" else fb
        d.text((x + 2, cy + 3), l, font=f, fill=(0, 0, 0)); d.text((x, cy), l, font=f, fill=BLUE if k == "t" else (240, 246, 255))
        cy += 64 if k == "t" else 50
    return cy

def title(img, txt, y, size=120):
    d = ImageDraw.Draw(img); f = font(size, 700, True)
    while d.textlength(txt, font=f) > 860: size -= 6; f = font(size, 700, True)
    d.text((W / 2 + 3, y + 4), txt, font=f, anchor="ma", fill=(0, 0, 0)); d.text((W / 2, y), txt, font=f, anchor="ma", fill=BLUE)

R = json.load(open(sys.argv[1])); out = Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
n = 0
def save(img):
    global n; n += 1; img.save(out / f"{n:02d}.jpg", quality=93)

# 1 cover
c = R["cover"]; img = cover(c["photo"], c.get("offset"))
ov = Image.new("RGBA", (W, H)); ImageDraw.Draw(ov).rounded_rectangle((70, 760, 1010, 1250), 36, fill=(10, 14, 22, 135))
img = Image.alpha_composite(img.convert("RGBA"), ov).convert("RGB")
title(img, R["name"], 795, 96)
d = ImageDraw.Draw(img)
d.text((W / 2, 930), f"{R['rating']}/10", font=font(170, 750), anchor="ma", fill=BLUE)
d.text((W / 2, 1150), c["when"], font=font(44, 450), anchor="ma", fill=(240, 246, 255))
save(img)
# dishes
for s in R["dishes"]:
    img = cover(s["photo"], s.get("offset"), s.get("dy", 0))
    block(img, s["x"], s["y"], s["w"], [(f"{e['name']} ({e['score']}/10)", e["notes"]) for e in s["items"]])
    save(img)
# service + ambiance
s = R["service"]; img = cover(s["photo"], s.get("offset"))
block(img, 100, 300, 840, [("service", s["service"]), ("ambiance", s["ambiance"])]); save(img)
# menu
for m in R["menu"]:
    img = fit(m); save(img)
# map + verdict
v = R["verdict"]; img = fit(v["map"])
block(img, 100, 270, 840, [(v["headline"], v["notes"])]); save(img)
print("wrote", n, "slides to", out)
