"""Flash grid transition (learned from @jaybendonlifts CapCut tutorial, Drew sent 2026-12-26).

How it looks: the frame is split into a 3x3 grid. Over ~8 frames the cells flip one by one
from clip A to clip B in a random order. Each cell flashes solid white for 1 frame right before
it switches, so you see white rectangles popping across the grid.

CapCut way (from the tutorial): put clip B on a track above A, add a white image above that,
use rectangle masks on the white layer and on clip B, and move the masks to a new grid cell
every frame (keyframes, 1 frame apart), with the white mask one frame ahead of clip B.

This script does the same thing automatically:
  python flash_grid.py A.mp4 B.mp4 out.mp4 [--frames 8] [--grid 3] [--seed 4]
A's last frames and B's first frames overlap during the transition.
"""
import argparse, subprocess, random, tempfile, numpy as np
from pathlib import Path
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument("a"); ap.add_argument("b"); ap.add_argument("out")
ap.add_argument("--frames", type=int, default=8); ap.add_argument("--grid", type=int, default=3)
ap.add_argument("--seed", type=int, default=4); ap.add_argument("--fps", type=int, default=30)
o = ap.parse_args()

def probe(p):
    s = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                        "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", p], capture_output=True, text=True).stdout.split()
    return int(s[0]), int(s[1]), float(s[2])

w, h, da = probe(o.a); _, _, db = probe(o.b)
tmp = Path(tempfile.mkdtemp())
scale = f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},fps={o.fps}"
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", o.a, "-vf", scale, str(tmp / "a_%05d.png")], stdin=subprocess.DEVNULL)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", o.b, "-vf", scale, str(tmp / "b_%05d.png")], stdin=subprocess.DEVNULL)
A = sorted(tmp.glob("a_*.png")); B = sorted(tmp.glob("b_*.png"))
n, g = o.frames, o.grid
cells = [(r, c) for r in range(g) for c in range(g)]
random.Random(o.seed).shuffle(cells)
# when each cell flips to B (spread over the transition); it is white the frame before
flip = {cell: 1 + round(i * (n - 2) / (len(cells) - 1)) for i, cell in enumerate(cells)}
out = tmp / "out"; out.mkdir()
k = 0
def put(arr):
    global k; k += 1; Image.fromarray(arr).save(out / f"{k:05d}.png")
for f in A[:-n]: put(np.asarray(Image.open(f).convert("RGB")))
for t in range(n):
    fa = np.asarray(Image.open(A[len(A) - n + t]).convert("RGB")).copy()
    fb = np.asarray(Image.open(B[t]).convert("RGB"))
    for (r, c), ft in flip.items():
        y0, y1, x0, x1 = r * h // g, (r + 1) * h // g, c * w // g, (c + 1) * w // g
        if t == ft - 1: fa[y0:y1, x0:x1] = 255            # 1-frame white flash
        elif t >= ft: fa[y0:y1, x0:x1] = fb[y0:y1, x0:x1]
    put(fa)
for f in B[n:]: put(np.asarray(Image.open(f).convert("RGB")))
# audio: A then B, cut at the same point (skipped if either clip has no audio)
def has_audio(p): return bool(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", p], capture_output=True, text=True).stdout.strip())
cmd = ["ffmpeg", "-v", "error", "-y", "-framerate", str(o.fps), "-i", str(out / "%05d.png")]
if has_audio(o.a) and has_audio(o.b):
    cmd += ["-i", o.a, "-i", o.b, "-filter_complex", f"[1:a]atrim=0:{da - n / o.fps}[x];[x][2:a]concat=n=2:v=0:a=1[aud]", "-map", "0:v", "-map", "[aud]"]
subprocess.run(cmd + ["-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", o.out], stdin=subprocess.DEVNULL)
print("wrote", o.out)
