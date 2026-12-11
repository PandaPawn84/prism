"""Draws assets/icon.png (1024x1024) with nothing but the standard library.
Run: python3 assets/make_icon.py"""
import math, os, struct, zlib

N = 1024

def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)

def rrect_dist(px, py, lo=100, hi=924, r=185):
    cx, cy = (lo + hi) / 2, (lo + hi) / 2
    qx, qy = abs(px - cx) - ((hi - lo) / 2 - r), abs(py - cy) - ((hi - lo) / 2 - r)
    return math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - r

cover = lambda d: max(0.0, min(1.0, 0.5 - d))  # signed distance -> pixel coverage

# A flat prism: one solid triangle on a solid tile, cut into three bands,
# like a question split into its clues. No gradient, no glow.
TILE = (194, 96, 14)      # buzzer amber, a step brighter than the in-app accent
TRI = [(512, 270), (262, 730), (762, 730)]
CUTS = (423, 576)         # y of the two gaps between bands
GAP = 15                  # half-height of each gap

def tri_dist(px, py):
    """Signed distance to the triangle (negative inside), rounded corners via offset."""
    d = []
    for i in range(3):
        (ax, ay), (bx, by) = TRI[i], TRI[(i + 1) % 3]
        nx, ny = -(by - ay), bx - ax
        L = math.hypot(nx, ny)
        d.append(((px - ax) * nx + (py - ay) * ny) / L)
    return max(d)

def over(dst, src, a):
    return tuple(d + (s - d) * a for d, s in zip(dst, src))

rows = []
for y in range(N):
    row = bytearray()
    py = y + 0.5
    for x in range(N):
        px = x + 0.5
        d = rrect_dist(px, py)
        alpha = cover(d)
        if alpha <= 0:
            s = max(0.0, 1 - rrect_dist(px, py - 10) / 26) ** 2 * 0.22 if d < 40 else 0
            row += bytes((0, 0, 0, int(s * 255)))
            continue
        col = TILE
        inside = cover(tri_dist(px, py))   # triangle body
        gap = max(cover(abs(py - c) - GAP) for c in CUTS)
        col = over(col, (255, 255, 255), inside * (1 - gap))
        row += bytes((int(col[0]), int(col[1]), int(col[2]), int(alpha * 255)))
    rows.append(b"\x00" + bytes(row))

def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", N, N, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "icon.png"), "wb") as f:
    f.write(png)
print("wrote icon.png")
