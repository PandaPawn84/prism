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

TRI = [(512, 290), (292, 690), (732, 690)]
IN = ((150, 585), (402, 490))          # white light going in
MID = ((402, 490), (622, 490))         # faint path through the glass
OUT = [((622, 490), (880, 430), (255, 138, 92)), ((622, 490), (880, 520), (255, 211, 92)), ((622, 490), (880, 610), (127, 224, 195))]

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
            # soft shadow under the tile, like Lumen's icon
            s = max(0.0, 1 - rrect_dist(px, py - 10) / 26) ** 2 * 0.22 if d < 40 else 0
            row += bytes((0, 0, 0, int(s * 255)))
            continue
        t = (py - 100) / 824
        col = (58 + (30 - 58) * t, 60 + (31 - 60) * t, 110 + (64 - 110) * t)   # deep indigo, darker than Lumen's
        col = over(col, (255, 255, 255), cover(seg_dist(px, py, *IN[0], *IN[1]) - 11))
        col = over(col, (255, 255, 255), 0.35 * cover(seg_dist(px, py, *MID[0], *MID[1]) - 7))
        for a, b, c in OUT:
            col = over(col, c, cover(seg_dist(px, py, *a, *b) - 13))
        dt = min(seg_dist(px, py, *TRI[i], *TRI[(i + 1) % 3]) for i in range(3))
        col = over(col, (255, 255, 255), cover(dt - 17))
        row += bytes((int(col[0]), int(col[1]), int(col[2]), int(alpha * 255)))
    rows.append(b"\x00" + bytes(row))

def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", N, N, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "icon.png"), "wb") as f:
    f.write(png)
print("wrote icon.png")
