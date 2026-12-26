"""The house, the smaller house, the apartment building and the lighthouse, built board by board.

Every plank, tile and stone is its own shape with its own color, so they need no pictures. Blender
works out how much of the sky each corner sees, for the soft shade under eaves and sills.

    python homes.py ../../assets/island/homes.bin.gz

The file is gzip over: the length of a JSON note, the note, then the numbers it describes.
"""
import gzip
import json
import math
import struct
import sys

import bpy
import numpy as np

rng = np.random.default_rng(4)
PLAIN, WOOD, STONE, METAL, LIT = range(5)


def rgb(hex_):
    c = np.array([int(hex_[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


WHITE, CREAM, SHADE = rgb('#f3ece0'), rgb('#ead9bd'), rgb('#d9bf9a')
CLAY, TEAL, BROWN = rgb('#b4502f'), rgb('#1f5a61'), rgb('#7a5233')
STONES = [rgb(c) for c in ('#a39383', '#8d8076', '#b7a692', '#978470', '#7f766e')]
BRICK = [rgb(c) for c in ('#b0624a', '#9c5240', '#c17559', '#a85a44')]
IRON, GLASS, LEAF = rgb('#22343a'), rgb('#7fb0bd'), rgb('#4d7a35')
GLOW = rgb('#ffc97a')


class Model:
    def __init__(self):
        self.quads, self.colors, self.kinds = [], [], []
        self.move = np.eye(4)

    def face(self, points, color, kind=PLAIN):
        p = np.asarray(points, float)
        if len(p) == 3:
            p = np.vstack([p, p[2]])
        p = p @ self.move[:3, :3].T + self.move[:3, 3]
        self.quads.append(p)
        self.colors.append(color)
        self.kinds.append(kind)

    def box(self, w, h, d, x, y, z, color, kind=PLAIN, bevel=0.03, vary=0.05, tilt=0.0, turn=0.0, lean=0.0, skip=''):
        """A box with its corners taken off. `y` is its middle, up is y, and the front is +z."""
        color = np.asarray(color) * (1 + rng.normal(0, vary))
        b = min(bevel, w / 3, h / 3, d / 3)
        half = np.array([w, h, d]) / 2
        cx, sx, cy, sy, cz, sz = (f(a) for a in (lean, turn, tilt) for f in (math.cos, math.sin))
        spin = (np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]]) @ np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
                @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]))
        at = lambda p: spin @ np.asarray(p) + [x, y, z]
        names = {(0, 1): 'r', (0, -1): 'l', (1, 1): 't', (1, -1): 'b', (2, 1): 'f', (2, -1): 'k'}
        for axis in range(3):
            u, v = (axis + 1) % 3, (axis + 2) % 3
            for s in (1, -1):
                if names[(axis, s)] in skip:
                    continue
                corners = []
                for a, c in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    p = np.zeros(3); p[axis] = s * half[axis]
                    p[u], p[v] = a * (half[u] - b), c * (half[v] - b)
                    corners.append(at(p))
                self.face(corners if s > 0 else corners[::-1], color, kind)
            if b > 0.004:
                for s in (1, -1):
                    for t in (1, -1):
                        if (axis == 1) and ('b' in skip or 't' in skip) and False:
                            continue
                        p = []
                        for e, (i, j) in ((-1, (0, 1)), (1, (0, 1)), (1, (1, 0)), (-1, (1, 0))):
                            q = np.zeros(3); q[axis] = e * (half[axis] - b)
                            q[u] = s * (half[u] - b * i); q[v] = t * (half[v] - b * j)
                            p.append(at(q))
                        self.face(p if s * t < 0 else p[::-1], color, kind)

    def lathe(self, profile, sides, x, z, color, kind=PLAIN, smooth=True, vary=0.0, start=0.0):
        """Spins a list of (radius, height) around an upright line."""
        for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
            for i in range(sides):
                a, b = (start + (i + k) / sides * 2 * math.pi for k in (0, 1))
                p = lambda r, y, t: [x + math.sin(t) * r, y, z + math.cos(t) * r]
                c = color(i, y0) if callable(color) else color * (1 + rng.normal(0, vary) if vary else 1)
                self.face([p(r0, y0, a), p(r0, y0, b), p(r1, y1, b), p(r1, y1, a)], c, kind)

    def rod(self, a, b, r, color, kind=METAL, sides=6):
        a, b = np.asarray(a, float), np.asarray(b, float)
        d = b - a; d /= np.linalg.norm(d)
        u = np.cross(d, [0.31, 0.9, 0.2]); u /= np.linalg.norm(u); v = np.cross(d, u)
        ring = [u * math.cos(t) * r + v * math.sin(t) * r for t in np.linspace(0, 2 * math.pi, sides + 1)]
        for p, q in zip(ring, ring[1:]):
            self.face([a + p, a + q, b + q, b + p], color, kind)


def place(x=0, y=0, z=0, turn=0.0):
    c, s = math.cos(turn), math.sin(turn)
    return np.array([[c, 0, s, x], [0, 1, 0, y], [-s, 0, c, z], [0, 0, 0, 1.0]])


def siding(m, w, h, color, top=None, step=0.24, holes=()):
    """A wall of overlapping boards, on the plane z=0, from x -w/2 to w/2. `top` cuts it to a gable."""
    rows = math.ceil(h / step)
    for i in range(rows):
        y = i * step
        half = w / 2 if top is None else min(w / 2, top(y + step * 0.5))
        if half < 0.08:
            break
        spans = [(-half, half)]
        for x0, x1, y0, y1 in holes:
            if y + step > y0 and y < y1:
                spans = [s for a, b in spans for s in ((a, min(b, x0)), (max(a, x1), b)) if s[1] - s[0] > 0.02]
        for a, b in spans:
            cuts = max(1, round((b - a) / 1.3))
            edges = np.linspace(a, b, cuts + 1)
            tone = color * (1 + rng.normal(0, 0.035))
            for p, q in zip(edges, edges[1:]):
                m.face([[p, y, 0.065], [q, y, 0.065], [q, y + step, 0.012], [p, y + step, 0.012]], tone, WOOD)
                m.face([[p, y, 0.0], [q, y, 0.0], [q, y, 0.065], [p, y, 0.065]], tone * 0.6, WOOD)


def tiles(m, w, run, rise, color, size=(0.40, 0.42), trim=None):
    """One side of a roof, from its low edge at z=run to its high edge at z=0, along x."""
    long = math.hypot(run, rise); pitch = math.atan2(rise, run)
    rows, cols = math.ceil(long / size[1]), math.ceil(w / size[0])
    c, s = math.cos(pitch), math.sin(pitch)
    at = lambda x, d, up: [x, rise - d * s + up * c, d * c + up * s]
    m.face([at(-w / 2, 0, -0.10), at(-w / 2, long, -0.10), at(w / 2, long, -0.10), at(w / 2, 0, -0.10)][::1], color * 0.4)
    m.face([at(-w / 2, 0, -0.12), at(w / 2, 0, -0.12), at(w / 2, long, -0.12), at(-w / 2, long, -0.12)], WHITE * 0.75, WOOD)
    for r in range(rows):
        for k in range(cols + r % 2):
            x0 = -w / 2 + (k - 0.5 * (r % 2)) * w / cols
            x1 = min(w / 2, x0 + w / cols); x0 = max(-w / 2, x0)
            if x1 - x0 < 0.05:
                continue
            tone = color * (1 + rng.normal(0, 0.13)) * np.array([1, 1 + rng.normal(0, 0.05), 1 + rng.normal(0, 0.06)])
            d0, d1 = r * size[1] - 0.05, min(long + 0.06, (r + 1) * size[1] + rng.uniform(0, 0.035))
            lift = rng.uniform(0, 0.014)
            mid = (x0 + x1) / 2; g = 0.012
            crown = 0.045
            # A little rounded, so each catches the light.
            for a, b, ua, ub in ((x0 + g, mid, 0, crown), (mid, x1 - g, crown, 0)):
                m.face([at(a, d0, -0.02 + ua), at(a, d1, 0.05 + lift + ua), at(b, d1, 0.05 + lift + ub), at(b, d0, -0.02 + ub)], tone)
                m.face([at(a, d1, 0.05 + lift + ua), at(a, d1, -0.03), at(b, d1, -0.03), at(b, d1, 0.05 + lift + ub)], tone * 0.72)


def gable_roof(m, w, depth, rise, y, color, over=0.45):
    """A roof with its ridge along x. The walls' tops are at `y`, `depth` apart."""
    run = depth / 2 + over
    full = rise * run / (depth / 2)
    y += 0.2  # so it lies on the walls, not in them
    base = m.move.copy()
    for turn in (0, math.pi):
        m.move = base @ place(0, y - (full - rise), 0, turn)
        tiles(m, w, run, full, color)
        # Gutter and the board behind it.
        m.box(w, 0.16, 0.05, 0, -0.10, run - 0.03, WHITE, WOOD, 0.01)
        m.box(w + 0.06, 0.09, 0.12, 0, -0.03, run + 0.07, IRON * 1.6, METAL, 0.03)
    m.move = base @ place(0, y - (full - rise), 0)
    for k in range(round(w / 0.42)):
        x = -w / 2 + (k + 0.5) * w / round(w / 0.42)
        m.box(w / round(w / 0.42) - 0.015, 0.13, 0.30, x, full + 0.05, 0, color * 0.92, PLAIN, 0.045, 0.1)
    long = math.hypot(run, full); pitch = math.atan2(full, run)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box(0.07, 0.24, long + 0.05, sx * (w / 2 + 0.02), full / 2 - 0.04, sz * run / 2, WHITE, WOOD, 0.015, lean=sz * pitch)
    m.move = base


def window(m, w, h, x, y, shutters=True, flowers=False, cols=2, rows=2):
    """On the plane z=0, facing +z."""
    m.box(w, h, 0.03, x, y, -0.02, GLASS, LIT, 0, 0, skip='tblrk')
    t = 0.085
    for s in (-1, 1):
        m.box(t, h + 2 * t, 0.17, x + s * (w + t) / 2, y, 0.04, WHITE, WOOD, 0.015, 0.02, skip='k')
        m.box(w + (4 if s > 0 else 2) * t, t * (1.3 if s > 0 else 1), 0.17 if s > 0 else 0.15, x, y + s * (h + t) / 2, 0.04, WHITE, WOOD, 0.015, 0.02, skip='k')
    m.box(w + 0.42, 0.07, 0.27, x, y - h / 2 - 0.12, 0.09, WHITE, WOOD, 0.02, 0.02, skip='k')
    for i in range(1, cols):
        m.box(0.045, h, 0.05, x - w / 2 + w * i / cols, y, 0.01, WHITE, WOOD, 0.008, 0, skip='ktb')
    for j in range(1, rows):
        m.box(w, 0.045, 0.05, x, y - h / 2 + h * j / rows, 0.012, WHITE, WOOD, 0.008, 0, skip='klr')
    if shutters:
        for s in (-1, 1):
            sx = x + s * (w / 2 + t + 0.23)
            m.box(0.40, h + 0.14, 0.055, sx, y, 0.095, TEAL, WOOD, 0.015, 0.03, skip='k')
            for k in range(int(h / 0.13)):
                m.box(0.29, 0.07, 0.03, sx, y - h / 2 + 0.09 + k * 0.13, 0.13, TEAL * 1.15, WOOD, 0, 0.05, lean=-0.45, skip='klr')
    if flowers:
        m.box(w + 0.3, 0.2, 0.24, x, y - h / 2 - 0.24, 0.20, BROWN, WOOD, 0.02)
        plants(m, x, y - h / 2 - 0.10, 0.22, w * 0.55, 34)


BLOOMS = [rgb(c) for c in ('#e8503a', '#f3b23c', '#f6e7ef', '#e56d9a')]


def plants(m, x, y, z, wide, many, deep=0.13, tall=0.26):
    for _ in range(many):
        px, pz, h = x + rng.uniform(-wide, wide), z + rng.uniform(-deep, deep), rng.uniform(0.4, 1) * tall
        s = rng.uniform(0.035, 0.07); a = rng.random() * 3
        c = LEAF * rng.uniform(0.6, 1.5) if rng.random() < 0.62 else BLOOMS[rng.integers(4)]
        dx, dz = math.cos(a) * s, math.sin(a) * s
        for k in (0, 1):
            m.face([[px - dx, y + h - s, pz - dz], [px + dx, y + h - s * 0.4, pz + dz], [px + dz * 0.5, y + h + s, pz - dx * 0.5], [px - dx - dz * 0.4, y + h + s * 0.5, pz - dz + dx]], c)
            dx, dz = -dz, dx


def stonework(m, w, h, d, y, row=0.42):
    """A foundation of rough blocks around a filled middle. `y` is its top."""
    m.box(w - 0.24, h, d - 0.24, 0, y - h / 2, 0, STONES[1] * 0.45, STONE, 0)
    base = m.move.copy()
    for long, far, turn in ((w, d / 2, 0), (w, d / 2, math.pi), (d, w / 2, math.pi / 2), (d, w / 2, -math.pi / 2)):
        m.move = base @ place(0, y - h, 0, turn)
        yy = 0
        while yy < h - 0.05:
            r = min(row * rng.uniform(0.8, 1.2), h - yy)
            if h - yy - r < 0.12:
                r = h - yy
            x = -long / 2
            while x < long / 2 - 0.02:
                b = min(rng.uniform(0.45, 1.05), long / 2 - x)
                if long / 2 - x - b < 0.25:
                    b = long / 2 - x
                m.box(b - 0.03, r - 0.03, 0.28, x + b / 2, yy + r / 2, far - 0.12 + rng.uniform(-0.02, 0.04), STONES[rng.integers(5)], STONE, 0.055, 0.1, tilt=rng.normal(0, 0.012), skip='k')
                x += b
            yy += r
    m.move = base


def paving(m, w, d, y, x=0, z=0):
    """Flagstones."""
    zz = -d / 2
    while zz < d / 2 - 0.02:
        r = min(rng.uniform(0.55, 0.85), d / 2 - zz)
        if d / 2 - zz - r < 0.3: r = d / 2 - zz
        xx = -w / 2
        while xx < w / 2 - 0.02:
            b = min(rng.uniform(0.6, 1.2), w / 2 - xx)
            if w / 2 - xx - b < 0.35: b = w / 2 - xx
            m.box(b - 0.04, 0.1, r - 0.04, x + xx + b / 2, y + rng.uniform(-0.01, 0.012), z + zz + r / 2, STONES[rng.integers(5)] * 1.1, STONE, 0.035, 0.08, skip='b')
            xx += b
        zz += r


def chimney(m, x, z, y0, y1, w=0.95):
    row = 0.17
    n = round((y1 - y0) / row)
    for i in range(n):
        y = y0 + (i + 0.5) * row
        grow = 0.09 if i >= n - 3 else 0
        half = (w + grow) / 2
        for turn in range(4):
            base = m.move.copy()
            m.move = base @ place(x, 0, z, turn * math.pi / 2)
            shift = 0.2 * (i % 2)
            for k in range(3):
                a = max(-half, -half + (k - 0.5 * (i % 2)) * half * 2 / 2.5); b = min(half, a + half * 2 / 2.5 if k or not i % 2 else -half + half * 0.4)
                if b - a > 0.06:
                    m.box(b - a - 0.02, row - 0.02, 0.1, (a + b) / 2, y, half - 0.05, BRICK[rng.integers(4)], STONE, 0.012, 0.1, skip='ktb')
            m.move = base
    m.box(w - 0.14, y1 - y0, w - 0.14, x, (y0 + y1) / 2, z, STONES[0] * 0.5, STONE, 0)
    m.box(w + 0.26, 0.13, w + 0.26, x, y1 + 0.05, z, STONES[2], STONE, 0.03)
    for s in (-1, 1):
        m.lathe([(0.15, y1 + 0.1), (0.13, y1 + 0.5), (0.17, y1 + 0.52), (0.17, y1 + 0.6), (0.11, y1 + 0.6), (0.10, y1 + 0.3)], 10, x + s * 0.2, z, CLAY * 1.1)


def door(m, x, y, w=1.05, h=2.1, color=TEAL):
    m.box(w, h, 0.08, x, y + h / 2, 0.03, color, WOOD, 0.01, skip='k')
    for px in (-1, 1):
        m.box(w * 0.32, h * 0.30, 0.04, x + px * w * 0.22, y + h * 0.24, 0.075, color * 1.2, WOOD, 0.015, skip='k')
    m.box(w * 0.68, h * 0.30, 0.02, x, y + h * 0.70, 0.076, GLASS, LIT, 0, 0, skip='tblrk')
    for k in (-1, 0, 1):
        m.box(0.035, h * 0.32, 0.04, x + k * w * 0.34 , y + h * 0.70, 0.085, color * 1.2, WOOD, 0.006, 0, skip='k')
    for k in (-1, 0, 1):
        m.box(w * 0.70, 0.035, 0.04, x, y + h * (0.70 + 0.15 * k), 0.085, color * 1.2, WOOD, 0.006, 0, skip='k')
    for s in (-1, 1):
        m.box(0.13, h + 0.12, 0.18, x + s * (w / 2 + 0.065), y + h / 2 + 0.05, 0.05, WHITE, WOOD, 0.02, 0.02, skip='k')
    m.box(w + 0.42, 0.18, 0.2, x, y + h + 0.13, 0.06, WHITE, WOOD, 0.03, 0.02, skip='k')
    m.rod([x + w * 0.38, y + h * 0.46, 0.07], [x + w * 0.38, y + h * 0.46, 0.16], 0.045, rgb('#d8a63f'))


def lantern(m, x, y, z):
    m.rod([x, y + 0.2, z - 0.2], [x, y + 0.24, z], 0.02, IRON)
    m.box(0.15, 0.22, 0.15, x, y, z, GLOW, LIT, 0, 0)
    m.lathe([(0.0, y + 0.26), (0.15, y + 0.12)][::-1], 6, x, z, IRON, METAL)
    m.lathe([(0.12, y - 0.11), (0.07, y - 0.16), (0, y - 0.17)][::-1], 6, x, z, IRON, METAL)


def fence(m, points, y, tall=0.85, gap=0.2):
    for a, b in zip(points, points[1:]):
        a, b = np.array(a, float), np.array(b, float); long = np.linalg.norm(b - a)
        base = m.move.copy(); mid = (a + b) / 2
        m.move = base @ place(mid[0], y, mid[1], -math.atan2(b[1] - a[1], b[0] - a[0]))
        for yy in (0.24, 0.62):
            m.box(long, 0.07, 0.045, 0, yy, 0, WHITE, WOOD, 0.01, 0.02)
        n = round(long / gap)
        for i in range(n + 1):
            x = -long / 2 + i * long / n; post = i in (0, n)
            h = tall + 0.18 if post else tall
            w = 0.14 if post else 0.09
            m.box(w, h, w if post else 0.03, x, h / 2, 0.0 if post else 0.035, WHITE, WOOD, 0.012, 0.03, skip='b')
            if not post:
                m.face([[x - w / 2, h - 0.01, 0.05], [x + w / 2, h - 0.01, 0.05], [x, h + 0.08, 0.05]], WHITE)
                m.face([[x + w / 2, h - 0.01, 0.02], [x - w / 2, h - 0.01, 0.02], [x, h + 0.08, 0.02]], WHITE)
            else:
                m.lathe([(0.09, h), (0.10, h + 0.05), (0.06, h + 0.13), (0, h + 0.17)], 8, x, 0, WHITE)
        m.move = base


def pot(m, x, y, z, size=1.0):
    m.lathe([(0.22 * size, y), (0.32 * size, y + 0.42 * size), (0.36 * size, y + 0.43 * size), (0.36 * size, y + 0.52 * size), (0.28 * size, y + 0.5 * size)], 12, x, z, CLAY * 1.15, vary=0.02)
    plants(m, x, y + 0.45 * size, z, 0.25 * size, 60, 0.25 * size, 0.5 * size)


def body(m, w, h, d, y, color, gable=0.0, holes=(), side_holes=(), step=0.24):
    """Four walls of boards. With a `gable`, the walls on the x sides go up to a point."""
    base = m.move.copy()
    top = lambda yy: 1e9 if yy < h else (d / 2) * max(0.0, 1 - (yy - h) / gable)
    for turn in (0, math.pi):
        m.move = base @ place(0, y, 0, turn) @ place(0, 0, d / 2)
        siding(m, w, h, color, holes=holes if turn == 0 else (), step=step)
    for turn in (math.pi / 2, -math.pi / 2):
        m.move = base @ place(0, y, 0, turn) @ place(0, 0, w / 2)
        siding(m, d, h + gable, color * 0.98, top=top if gable else None, holes=side_holes, step=step)
    m.move = base
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box(0.2, h, 0.2, sx * (w / 2), y + h / 2, sz * (d / 2), WHITE, WOOD, 0.02, 0.02, skip='tb')
    m.box(w + 0.2, 0.18, d + 0.2, 0, y + 0.05, 0, WHITE, WOOD, 0.03)


def cottage():
    m = Model()
    stonework(m, 11, 1.5, 9, 0.42)
    paving(m, 10.9, 8.9, 0.42)
    y = 0.5
    base = m.move.copy()
    # The main house.
    m.move = base @ place(-0.8, 0, -0.3)
    w, h, d = 7, 4.6, 5.2
    ups, downs = [-2.3, 0, 2.3], [-2.3, 2.3]
    holes = [(x - 0.6, x + 0.6, 3.0, 4.2) for x in ups] + [(x - 0.68, x + 0.68, 0.75, 2.2) for x in downs] + [(-0.6, 0.6, 0, 2.2)]
    body(m, w, h, d, y, CREAM, gable=2.6, holes=holes, side_holes=[(-0.5, 0.5, 3.0, 4.15), (-0.55, 0.55, 0.8, 2.1)])
    gable_roof(m, w + 0.9, d, 2.6, y + h, CLAY)
    m.move = base @ place(-0.8, y, -0.3 + d / 2)
    for x in ups:
        window(m, 1.0, 1.1, x, 3.62, cols=2, rows=2, shutters=True)
    for x in downs:
        window(m, 1.15, 1.35, x, 1.5, cols=2, rows=3, flowers=True)
    door(m, 0, 0.12)
    # A porch over the door.
    for sx in (-1, 1):
        m.box(0.17, 2.35, 0.17, sx * 1.05, 1.22, 1.35, WHITE, WOOD, 0.03, 0.02)
        m.box(0.27, 0.16, 0.27, sx * 1.05, 0.10, 1.35, WHITE, WOOD, 0.03, 0.02)
        m.box(0.09, 0.09, 0.62, sx * 1.05, 2.15, 1.1, WHITE, WOOD, 0.02, 0.02, lean=-0.75)
    m.box(2.5, 0.2, 0.16, 0, 2.45, 1.35, WHITE, WOOD, 0.02, 0.02)
    keep = m.move.copy()
    m.move = keep @ place(0, 2.5, 0)
    tiles(m, 2.75, 1.65, 0.62, CLAY, (0.36, 0.40))
    m.box(2.8, 0.13, 0.05, 0, -0.08, 1.64, WHITE, WOOD, 0.01)
    m.move = keep
    lantern(m, 0.92, 1.85, 0.25)
    m.box(1.9, 0.14, 1.0, 0, 0.0, 0.62, STONES[2], STONE, 0.04)
    for sx in (-1, 1):
        m.move = base @ place(-0.8 + sx * w / 2, y, -0.3, sx * math.pi / 2)
        window(m, 0.85, 1.05, 0, 3.55, shutters=True)
        if sx < 0:
            window(m, 0.95, 1.2, 0, 1.45, shutters=True)
    # Dormers, with their own little roofs.
    for x in (-1.9, 1.9):
        m.move = base @ place(-0.8 + x, y + h + 0.64, 1.12)
        m.box(1.15, 1.15, 1.7, 0, 0.45, -0.6, CREAM, WOOD, 0.02)
        for s in (-1, 1):
            m.box(0.12, 1.15, 0.12, s * 0.56, 0.45, 0.24, WHITE, WOOD, 0.02)
        keep = m.move.copy()
        m.move = keep @ place(0, 0, 0.26)
        window(m, 0.66, 0.72, 0, 0.52, shutters=False)
        m.face([[-0.66, 1.02, 0.02], [0.66, 1.02, 0.02], [0, 1.60, 0.02]], CREAM, WOOD)
        m.move = keep @ place(0, 0, -0.55, math.pi / 2)
        gable_roof(m, 1.95, 1.15, 0.58, 1.02, CLAY, over=0.2)
    m.move = base
    chimney(m, 1.35, -1.5, 5.6, 8.9)
    # The wing.
    m.move = base @ place(4.0, 0, 0.55)
    ww, wh, wd = 2.9, 2.75, 4.3
    m.move = m.move @ place(0, 0, 0, math.pi / 2)
    body(m, wd, wh, ww + 0.4, y, SHADE, gable=1.5, side_holes=[(-0.75, 0.75, 0.75, 2.2)], holes=[(-0.6, 0.6, 0.8, 2.1)])
    gable_roof(m, wd + 0.8, ww + 0.4, 1.5, y + wh, CLAY)
    m.move = base @ place(4.0, y, 0.55 + wd / 2)
    window(m, 1.35, 1.35, 0, 1.5, cols=3, rows=3, flowers=True)
    m.move = base @ place(4.0 + (ww + 0.4) / 2, y, 0.55, math.pi / 2)
    window(m, 1.05, 1.15, 0, 1.45)
    m.move = base
    fence(m, [(-5.35, 4.35), (-1.55, 4.35)], 0.45)
    fence(m, [(-0.05, 4.35), (5.35, 4.35)], 0.45)
    fence(m, [(-5.35, -1.0), (-5.35, 4.35)], 0.45)
    fence(m, [(5.35, 4.35), (5.35, 3.0)], 0.45)
    for i in range(3):
        m.box(1.5, 0.3, 0.5, -0.8, 0.28 - i * 0.28, 4.65 + i * 0.42, STONES[i], STONE, 0.05)
    pot(m, -2.35, 0.47, 3.0, 0.9); pot(m, 0.75, 0.47, 3.05, 0.9); pot(m, 2.0, 0.47, 3.9, 0.7)
    # A bench to watch the sea from.
    for k in range(3):
        m.box(1.7, 0.05, 0.13, -4.0, 0.95, 3.0 + k * 0.16, BROWN * 1.3, WOOD, 0.012)
    for k in range(3):
        m.box(1.7, 0.12, 0.04, -4.0, 1.14 + k * 0.17, 2.9 - k * 0.03, BROWN * 1.3, WOOD, 0.012)
    for s in (-1, 1):
        m.box(0.07, 0.5, 0.45, -4.0 + s * 0.72, 0.70, 3.14, BROWN, WOOD, 0.015)
        m.box(0.07, 1.05, 0.07, -4.0 + s * 0.72, 1.0, 2.86, BROWN, WOOD, 0.015)
    return m


def small_house():
    m = Model()
    stonework(m, 7.4, 1.5, 6.8, 0.42)
    paving(m, 7.3, 6.7, 0.42)
    y, w, h, d = 0.5, 4.9, 2.75, 4.0
    body(m, w, h, d, y, rgb('#d5dfd8'), gable=2.0, holes=[(-1.75, -0.35, 0.8, 2.15), (0.4, 1.6, 0, 2.2)], side_holes=[(-0.55, 0.55, 0.85, 2.0)])
    gable_roof(m, w + 0.8, d, 2.0, y + h, CLAY)
    m.move = place(0, y, d / 2)
    window(m, 1.2, 1.2, -1.05, 1.48, cols=2, rows=2, flowers=True)
    door(m, 1.0, 0.1, color=rgb('#b8452a'))
    m.move = place(1.0, y + 2.42, d / 2)
    tiles(m, 1.7, 0.9, 0.42, CLAY, (0.34, 0.36))
    m.move = place(0, y, d / 2)
    for s in (-1, 1):
        m.box(0.08, 0.08, 0.85, 1.0 + s * 0.7, 2.1, 0.42, WHITE, WOOD, 0.015, lean=-0.75)
    lantern(m, 1.85, 1.75, 0.22)
    for sx in (-1, 1):
        m.move = place(sx * w / 2, y, 0, sx * math.pi / 2)
        window(m, 0.9, 1.05, 0, 1.45)
        m.lathe([(0.36, 3.6)], 1, 0, 0, WHITE)
    m.move = np.eye(4)
    chimney(m, 1.5, -0.9, 4.3, 6.3, 0.8)
    pot(m, -2.4, 0.47, 2.6, 0.9); pot(m, 2.75, 0.47, 2.5, 0.75)
    fence(m, [(-3.55, 3.25), (0.2, 3.25)], 0.45); fence(m, [(1.8, 3.25), (3.55, 3.25)], 0.45)
    fence(m, [(-3.55, -0.6), (-3.55, 3.25)], 0.45); fence(m, [(3.55, 3.25), (3.55, -0.6)], 0.45)
    for i in range(3):
        m.box(1.4, 0.3, 0.5, 1.0, 0.28 - i * 0.28, 3.55 + i * 0.42, STONES[i], STONE, 0.05)
    return m


def apartments():
    m = Model()
    stonework(m, 9, 1.5, 8, 0.42)
    paving(m, 8.9, 7.9, 0.42)
    y, w, h, d = 0.45, 6.4, 11.6, 5.4
    row, brick = 0.29, 0.86
    spots = [(c * 2.0, 1.75 + f * 2.2) for f in range(5) for c in (-1, 0, 1) if (f, c) != (0, 0)]
    for turn, long, deep in ((0, w, d), (math.pi, w, d), (math.pi / 2, d, w), (-math.pi / 2, d, w)):
        m.move = place(0, y, 0, turn) @ place(0, 0, deep / 2)
        m.face([[-long / 2, 0, -0.02], [long / 2, 0, -0.02], [long / 2, h, -0.02], [-long / 2, h, -0.02]], STONES[2] * 0.7, STONE)
        side = turn != 0
        holes = [(x - 0.6, x + 0.6, yy - y - 0.68, yy - y + 0.68) for x, yy in spots] if not side else [(x - 0.6, x + 0.6, yy - y - 0.68, yy - y + 0.68) for f in range(5) for x in (-1.2, 1.2) for yy in [1.75 + f * 2.2]]
        if not side:
            holes.append((-0.85, 0.85, 0, 2.35))
        for r in range(int(h / row)):
            x = -long / 2 - (r % 2) * brick / 2
            while x < long / 2:
                a, b, yy = max(x, -long / 2), min(x + brick, long / 2), r * row
                x += brick
                parts = [(a, b)]
                for x0, x1, y0, y1 in holes:
                    if yy + row > y0 + 0.05 and yy < y1 - 0.05:
                        parts = [q for p0, p1 in parts for q in ((p0, min(p1, x0)), (max(p0, x1), p1)) if q[1] - q[0] > 0.04]
                for p0, p1 in parts:
                    tone = BRICK[rng.integers(4)] * (1 + rng.normal(0, 0.07)); g = 0.018; z = 0.03 + rng.uniform(0, 0.012)
                    m.face([[p0 + g, yy + g, z], [p1 - g, yy + g, z], [p1 - g, yy + row - g, z], [p0 + g, yy + row - g, z]], tone, STONE)
        for x, yy in (spots if not side else [(x, 1.75 + f * 2.2) for f in range(5) for x in (-1.2, 1.2)]):
            keep = m.move.copy(); m.move = keep @ place(0, -y, 0.02)
            window(m, 1.0, 1.15, x, yy, shutters=False, cols=2, rows=2)
            m.box(1.4, 0.16, 0.1, x, yy + 0.76, 0.06, STONES[2] * 1.2, STONE, 0.02, 0.03, skip='k')
            if not side and yy > 3 and x:
                fl = yy - 0.95
                m.box(1.75, 0.12, 0.85, x, fl, 0.44, STONES[2] * 1.1, STONE, 0.03, 0.03)
                for i in range(12):
                    m.rod([x - 0.82 + i * 1.64 / 11, fl, 0.83], [x - 0.82 + i * 1.64 / 11, fl + 0.62, 0.83], 0.014, IRON, sides=4)
                for s in (-1, 1):
                    for i in range(4):
                        m.rod([x + s * 0.83, fl, 0.1 + i * 0.22], [x + s * 0.83, fl + 0.62, 0.1 + i * 0.22], 0.014, IRON, sides=4)
                    m.rod([x + s * 0.83, fl + 0.62, 0.05], [x + s * 0.83, fl + 0.62, 0.84], 0.025, IRON, sides=5)
                m.rod([x - 0.84, fl + 0.62, 0.83], [x + 0.84, fl + 0.62, 0.83], 0.028, IRON, sides=5)
                if rng.random() < 0.6:
                    m.box(1.2, 0.16, 0.18, x, fl + 0.14, 0.68, BROWN, WOOD, 0.02); plants(m, x, fl + 0.16, 0.68, 0.55, 40, 0.09, 0.3)
            m.move = keep
    m.move = place(0, y, d / 2)
    door(m, 0, 0.05, 1.25, 2.15)
    m.box(2.3, 0.14, 1.15, 0, 2.62, 0.55, TEAL, METAL, 0.03)
    lantern(m, -0.95, 1.8, 0.2); lantern(m, 0.95, 1.8, 0.2)
    m.move = np.eye(4)
    for k, (grow, hh) in enumerate(((0.35, 0.22), (0.6, 0.18), (0.8, 0.14))):
        m.box(w + grow, hh, d + grow, 0, y + h + 0.08 + k * 0.17, 0, STONES[2] * 1.25, STONE, 0.04, 0.02)
    for i in range(16):
        for s in (-1, 1):
            m.box(0.16, 0.22, 0.24, -w / 2 + (i + 0.5) * w / 16, y + h - 0.05, s * (d / 2 + 0.12), STONES[2] * 1.2, STONE, 0.03)
    top = y + h + 0.5
    m.box(1.9, 1.5, 1.8, 1.4, top + 0.7, -0.7, BRICK[0], STONE, 0.03); m.box(2.1, 0.12, 2.0, 1.4, top + 1.5, -0.7, STONES[2], STONE, 0.03)
    for x, z in ((-1.6, -1.0),):
        for a in range(3):
            t = a * 2.094; m.rod([x + math.cos(t) * 0.55, top - 0.1, z + math.sin(t) * 0.55], [x + math.cos(t) * 0.5, top + 0.8, z + math.sin(t) * 0.5], 0.04, IRON)
        m.lathe([(0.0, top + 0.8), (0.72, top + 0.8), (0.72, top + 1.75), (0.76, top + 1.75), (0, top + 2.25)], 16, x, z, lambda i, yy: BROWN * (0.85 + 0.3 * ((i * 7) % 5) / 5), WOOD)
    for i in range(3):
        m.box(2.0, 0.3, 0.5, 0, 0.28 - i * 0.28, 4.2 + i * 0.42, STONES[i], STONE, 0.05)
    pot(m, -1.45, 0.47, 3.3, 1.0); pot(m, 1.45, 0.47, 3.3, 1.0)
    return m


def lighthouse():
    m = Model()
    # Rough stone at the foot, then painted brick, narrowing as it climbs.
    for r in range(4):
        n = 20
        for i in range(n):
            a = (i + 0.5 * (r % 2)) / n * 2 * math.pi
            far = 3.15 - r * 0.16
            keep = m.move; m.move = place(math.sin(a) * (far - 0.3), 0, math.cos(a) * (far - 0.3), a)
            m.box(2 * math.pi * far / n - 0.04, 0.38, 0.6, 0, -0.35 + r * 0.4, 0, STONES[rng.integers(5)], STONE, 0.06, 0.1, tilt=rng.normal(0, 0.01))
            m.move = keep
    m.lathe([(2.85, 1.22), (2.3, 1.30)], 32, 0, 0, STONES[2], STONE)
    y0, y1 = 1.25, 12.0
    radius = lambda y: 1.12 + 0.95 * (1 - (y - y0) / (y1 - y0)) ** 1.35
    rows, n = 46, 36
    red, white = rgb('#c23a22'), rgb('#f1e9da')
    for r in range(rows):
        a0, a1 = (y0 + (y1 - y0) * (r + k) / rows for k in (0, 1))
        band = int((a0 + 0.01 - y0) / (y1 - y0) * 5)
        for i in range(n):
            t = [(i + 0.5 * (r % 2) + k) / n * 2 * math.pi for k in (0.03, 0.97)]
            tone = (white if band % 2 else red) * (1 + rng.normal(0, 0.035))
            lift = rng.uniform(0, 0.012)
            g = 0.012
            p = lambda s, y: [math.sin(s) * (radius(y) + lift), y, math.cos(s) * (radius(y) + lift)]
            m.face([p(t[0], a0 + g), p(t[1], a0 + g), p(t[1], a1 - g), p(t[0], a1 - g)], tone, STONE)
        c = (white if band % 2 else red) * 0.5
        m.lathe([(radius(a0) - 0.02, a0), (radius(a1) - 0.02, a1)], n, 0, 0, c)
    # Windows going up the stairs.
    for a, y in ((0.2, 4.4), (-0.5, 7.0), (0.1, 9.6), (2.6, 5.6), (3.4, 8.4)):
        m.move = place(math.sin(a) * (radius(y) + 0.02), 0, math.cos(a) * (radius(y) + 0.02), a)
        window(m, 0.42, 0.75, 0, y, shutters=False, cols=2, rows=2)
    m.move = place(0, 1.2, radius(2.2) + 0.02)
    door(m, 0, 0.05, 0.9, 1.75)
    m.move = np.eye(4)
    m.box(1.6, 0.25, 0.9, 0, 1.15, 2.65, STONES[2], STONE, 0.05)
    # The gallery, on brackets.
    m.lathe([(1.12, 11.6), (1.2, 11.75), (1.75, 12.05), (1.85, 12.08), (1.85, 12.26), (0.9, 12.26)], 32, 0, 0, IRON * 1.5, METAL)
    for i in range(12):
        a = i / 12 * 2 * math.pi
        p = lambda r, y: [math.sin(a) * r, y, math.cos(a) * r]
        m.rod(p(1.16, 11.25), p(1.7, 12.02), 0.05, WHITE)
        m.rod(p(1.76, 12.2), p(1.76, 13.05), 0.032, IRON)
        m.lathe([(0.05, 13.05), (0.06, 13.1), (0, 13.16)], 6, *[p(1.76, 0)[k] for k in (0, 2)], IRON, METAL)
    for y in (12.5, 12.77, 13.04):
        ring = [[math.sin(t) * 1.76, y, math.cos(t) * 1.76] for t in np.linspace(0, 2 * math.pi, 37)]
        for a, b in zip(ring, ring[1:]):
            m.rod(a, b, 0.02 if y < 13 else 0.032, IRON, sides=5)
    # The lantern room.
    m.lathe([(0.98, 12.2), (0.98, 12.62), (1.02, 12.66), (0.92, 12.68)], 16, 0, 0, red * 0.95)
    for i in range(8):
        a, b = (i / 8 * 2 * math.pi, (i + 1) / 8 * 2 * math.pi)
        p = lambda t, r, y: [math.sin(t) * r, y, math.cos(t) * r]
        m.rod(p(a, 0.92, 12.65), p(a, 0.92, 14.0), 0.035, IRON)
        for y in (13.1, 13.55):
            m.rod(p(a, 0.92, y), p(b, 0.92, y), 0.018, IRON, sides=4)
    # The lens, a barrel of glass rings.
    lens = [(0.18, 12.7), (0.34, 12.85), (0.44, 13.05), (0.40, 13.08), (0.50, 13.2), (0.52, 13.3), (0.50, 13.4), (0.40, 13.5), (0.44, 13.53), (0.34, 13.75), (0.16, 13.9)]
    m.lathe(lens, 20, 0, 0, GLOW * 1.2, LIT)
    dome = [(1.12, 13.98), (1.14, 14.08), (0.98, 14.16)] + [(0.98 * math.cos(t), 14.16 + 0.78 * math.sin(t)) for t in np.linspace(0.15, 1.5, 9)]
    m.lathe(dome, 24, 0, 0, red, METAL)
    m.lathe([(0.12, 14.86), (0.16, 15.0), (0.1, 15.12), (0.02, 15.18), (0.015, 15.9), (0, 15.92)], 10, 0, 0, IRON, METAL)
    fence_ = [(math.sin(t) * 1.0, math.cos(t) * 1.0) for t in (0, 1)]
    del fence_
    return m


def lamp_post():
    m = Model()
    m.lathe([(0.24, 0), (0.24, 0.12), (0.16, 0.2), (0.13, 0.55), (0.10, 0.6), (0.065, 0.75), (0.055, 2.7), (0.10, 2.74), (0.10, 2.8), (0.05, 2.86)], 10, 0, 0, IRON * 1.3, METAL)
    m.lathe([(0.10, 2.86), (0.17, 2.92), (0.17, 2.96)], 6, 0, 0, IRON * 1.3, METAL)
    m.lathe([(0.15, 2.96), (0.24, 3.42)], 6, 0, 0, GLOW, LIT)
    for i in range(6):
        a = i / 6 * 2 * math.pi
        m.rod([math.sin(a) * 0.155, 2.96, math.cos(a) * 0.155], [math.sin(a) * 0.245, 3.42, math.cos(a) * 0.245], 0.016, IRON * 1.3, sides=4)
    m.lathe([(0.31, 3.40), (0.31, 3.45), (0.12, 3.64), (0.10, 3.70), (0.05, 3.72), (0.05, 3.78), (0, 3.84)], 6, 0, 0, IRON * 1.3, METAL)
    return m


def pack(name, m, smooth_kinds=(METAL,)):
    quads = np.array(m.quads); colors = np.array(m.colors); kinds = np.array(m.kinds, np.uint8)
    a, b = quads[:, 2] - quads[:, 0], quads[:, 3] - quads[:, 1]
    n = np.cross(a, b); flat = np.linalg.norm(n, axis=1) < 1e-9
    n[flat] = np.cross(quads[flat, 1] - quads[flat, 0], quads[flat, 2] - quads[flat, 0])
    size = np.linalg.norm(n, axis=1); ok = size > 1e-9
    quads, colors, kinds, n = quads[ok], colors[ok], kinds[ok], n[ok] / size[ok][:, None]
    # How much sky each corner sees.
    count = len(quads)
    mesh = bpy.data.meshes.new(name)
    lift = quads + n[:, None] * 0.0
    mesh.vertices.add(count * 4); mesh.loops.add(count * 4); mesh.polygons.add(count)
    blend = lift[..., [0, 2, 1]] * [1, -1, 1]
    mesh.vertices.foreach_set('co', blend.ravel())
    mesh.loops.foreach_set('vertex_index', np.arange(count * 4))
    mesh.polygons.foreach_set('loop_start', np.arange(count) * 4)
    mesh.update()
    mesh.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
    thing = bpy.data.objects.new(name, mesh)
    scene = bpy.context.scene
    for o in list(scene.collection.objects):
        scene.collection.objects.unlink(o)
    scene.collection.objects.link(thing)
    bpy.context.view_layer.objects.active = thing; thing.select_set(True)
    scene.render.engine = 'CYCLES'; scene.cycles.samples = 96
    if not scene.world:
        scene.world = bpy.data.worlds.new('w')
    scene.world.light_settings.distance = 3.2
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    ao = np.empty(count * 16, np.float32); mesh.color_attributes['ao'].data.foreach_get('color', ao)
    ao = ao.reshape(count, 4, 4)[..., 0]
    # A corner buried in its neighbor sees nothing. Take its face's better corners into account.
    ao = np.maximum(ao, ao.mean(1, keepdims=True) * 0.55)
    low, high = quads.reshape(-1, 3).min(0), quads.reshape(-1, 3).max(0)
    pos = np.round((quads - low) / (high - low) * 65535).astype('<u2')
    encode = np.clip(colors, 0, 1) ** (1 / 2.2)
    col = np.concatenate([np.repeat(encode[:, None], 4, 1), ao[..., None]], -1)
    col = np.round(np.clip(col, 0, 1) * 255).astype(np.uint8)
    way = np.round(n * 127).astype(np.int8)
    print(name, count, 'faces', 'ao', ao.mean().round(3), flush=True)
    note = {'name': name, 'faces': count, 'low': low.round(4).tolist(), 'high': high.round(4).tolist()}
    # Like with like, so it squeezes smaller. Each face's facing and kind are kept once.
    d = pos.reshape(-1, 3).T
    return note, [d.astype('<u2').tobytes(), col.reshape(-1, 4).T.tobytes(), way.T.tobytes(), kinds.tobytes()]


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    notes, data = [], []
    for name, build in (('keep', cottage), ('down', small_house), ('rent', apartments), ('lighthouse', lighthouse), ('lamp', lamp_post)):
        note, parts = pack(name, build())
        notes.append(note); data += parts
    head = json.dumps(notes).encode()
    head += b' ' * (-(len(head) + 4) % 4)
    raw = struct.pack('<I', len(head)) + head + b''.join(data)
    with open(sys.argv[1], 'wb') as f:
        f.write(gzip.compress(raw, 9, mtime=0))
    print(len(raw), 'raw')


main()
