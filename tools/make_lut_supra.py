"""Build a .cube LUT for the "supra" look (Drew's reference, 2026-12-26):
dark, crushed blacks, desaturated, teal-green mids/highs, warm orange kept (lights, sunset, skin)."""
import numpy as np, colorsys, sys
N = 33
def grade(rgb):
    r, g, b = rgb
    # exposure down a bit + contrast curve that crushes shadows and rolls off highlights
    x = np.clip(np.array([r, g, b]) * 0.9, 0, 1)
    x = np.where(x < 0.5, 0.5 * (2 * x) ** 1.45, 1 - 0.5 * (2 * (1 - x)) ** 1.15)
    h, s, v = colorsys.rgb_to_hsv(*x)
    deg = h * 360
    orange = max(0.0, 1 - abs(deg - 28) / 30)           # 0..1 how orange/red-orange
    s *= 0.72 + 0.45 * orange                            # mute everything, keep oranges rich
    if 160 < deg < 260: h = (h * 360 - 12) / 360 % 1    # push blues toward teal
    x = np.array(colorsys.hsv_to_rgb(h, min(s, 1), v))
    l = x.mean()
    tint = np.array([-0.018, 0.012, 0.004]) * (1 - orange)   # teal-green cast, not on oranges
    x = x + tint * (0.6 + 0.4 * l)
    return np.clip(x, 0, 1)
out = sys.argv[1]
with open(out, "w") as f:
    f.write('TITLE "drew supra teal-orange"\nLUT_3D_SIZE 33\n')
    for bi in range(N):
        for gi in range(N):
            for ri in range(N):
                o = grade((ri / (N - 1), gi / (N - 1), bi / (N - 1)))
                f.write("%.6f %.6f %.6f\n" % tuple(o))
print("wrote", out)
