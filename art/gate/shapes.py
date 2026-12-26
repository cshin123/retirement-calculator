"""The sea gate's shapes, worked out as height maps on simple curved surfaces.

Every part is a grid of points. The full grid goes to Blender to be lit, one point for each dot of
the picture that's wrapped around it. A much coarser copy, with the same wrapping, is what the page
draws. Units and axes are the page's: y is up, sea level is 0 and the gate faces +z.
"""
import numpy as np

# ---------- noise ----------
_PERM = np.random.default_rng(7).permutation(256).astype(np.int32)
_PERM = np.concatenate([_PERM, _PERM, _PERM])
_GRAD = np.random.default_rng(8).normal(size=(256, 3)).astype(np.float32)
_GRAD /= np.linalg.norm(_GRAD, axis=1, keepdims=True)


def noise(p):
    """Smooth noise from about -1 to 1 at each point."""
    p = np.asarray(p, np.float32)
    cell = np.floor(p).astype(np.int32)
    f = p - cell
    cell &= 255
    w = f * f * f * (f * (f * 6 - 15) + 10)
    total = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = _PERM[_PERM[_PERM[cell[..., 0] + dx] + cell[..., 1] + dy] + cell[..., 2] + dz]
                g = _GRAD[h]
                dot = g[..., 0] * (f[..., 0] - dx) + g[..., 1] * (f[..., 1] - dy) + g[..., 2] * (f[..., 2] - dz)
                k = (w[..., 0] if dx else 1 - w[..., 0]) * (w[..., 1] if dy else 1 - w[..., 1]) * (w[..., 2] if dz else 1 - w[..., 2])
                total = total + dot * k
    return total * 1.7


def fbm(p, layers=5, rough=0.5):
    p = np.asarray(p, np.float32)
    total, size, most = 0, 1.0, 0
    for i in range(layers):
        total = total + size * noise(p * 2.03**i + 17.3 * i)
        most += size
        size *= rough
    return total / most


def ridged(p, layers=5):
    p = np.asarray(p, np.float32)
    total, size, most = 0, 1.0, 0
    for i in range(layers):
        total = total + size * (1 - np.abs(noise(p * 2.07**i + 9.1 * i)) * 1.6)
        most += size
        size *= 0.5
    return total / most


def cells(x, y, seed=0):
    """Distance to the nearest and second nearest of scattered points, and the nearest one's number."""
    ix, iy = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    d1 = np.full(x.shape, 9.0, np.float32)
    d2 = d1.copy()
    who = np.zeros(x.shape, np.float32)
    for ax in (-1, 0, 1):
        for ay in (-1, 0, 1):
            cx, cy = ix + ax, iy + ay
            r1, r2 = rand(cx, cy, seed), rand(cx, cy, seed + 1)
            d = np.hypot(cx + r1 - x, cy + r2 - y).astype(np.float32)
            nearer = d < d1
            d2 = np.where(nearer, d1, np.minimum(d2, d))
            who = np.where(nearer, rand(cx, cy, seed + 2), who)
            d1 = np.where(nearer, d, d1)
    return d1, d2, who


def rand(a, b=0, seed=0):
    """A steady random number from 0 to 1 for each pair of whole numbers."""
    h = (np.asarray(a, np.int64) * 374761393 + np.asarray(b, np.int64) * 668265263 + seed * 2147483647) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 16)) * 2654435761) & 0xFFFFFFFF
    return ((h ^ (h >> 15)) & 0xFFFFFF) / 0xFFFFFF


def facets(x, y, seed, tilt=1.0):
    """Flat, tilted faces that meet in sharp edges, like split stone. Gives height and the cracks."""
    ix, iy = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    d1 = np.full(x.shape, 9.0, np.float32)
    d2 = d1.copy()
    face = np.zeros(x.shape, np.float32)
    for ax in (-1, 0, 1):
        for ay in (-1, 0, 1):
            cx, cy = ix + ax, iy + ay
            ox, oy = x - cx - rand(cx, cy, seed), y - cy - rand(cx, cy, seed + 1)
            d = np.hypot(ox, oy).astype(np.float32)
            plane = rand(cx, cy, seed + 2) - 0.5 + tilt * (ox * (rand(cx, cy, seed + 3) - 0.5) + oy * (rand(cx, cy, seed + 4) - 0.5) * 1.6)
            nearer = d < d1
            d2 = np.where(nearer, d1, np.minimum(d2, d))
            face = np.where(nearer, plane, face)
            d1 = np.where(nearer, d, d1)
    return face, smooth(0.05, 0.0, d2 - d1)


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def tint(*rgb):
    """A color as a painter would pick it, from 0 to 255, ready for light to be multiplied in."""
    return (np.array(rgb, np.float32) / 255) ** 2.2


def paint(under, color, amount):
    return under + (np.asarray(color, np.float32) - under) * np.asarray(amount)[..., None]


# ---------- stone and wood ----------
STONES = [tint(150, 134, 118), tint(122, 112, 106), tint(168, 148, 122), tint(134, 116, 104), tint(112, 108, 110)]


def masonry(s, y, seed=1, tall=1.42, wide=2.7, loop=None, joint=0.09, wear=1.0):
    """Courses of worn stone blocks. Gives height, a number for each block, and how much is mortar."""
    rng = np.random.default_rng(seed)
    low, high = float(y.min()) - 1, float(y.max()) + 3
    lines = [low]
    while lines[-1] < high:
        lines.append(lines[-1] + tall * rng.uniform(0.72, 1.25))
    lines = np.array(lines)
    p = np.stack([s * 0.9, y * 0.9, np.full_like(s, seed * 3.1)], -1)
    wob = noise(p * 0.7) * 0.1 + noise(p * 2.6) * 0.045
    ys = y + wob
    row = np.clip(np.searchsorted(lines, ys) - 1, 0, len(lines) - 2)
    below, above = ys - lines[row], lines[row + 1] - ys
    start, end = float(s.min()) - 0.01, float(s.max()) + 0.01
    side = np.zeros_like(s)
    block = np.zeros_like(s)
    xs = s + noise(p * 0.7 + 40) * 0.1 + noise(p * 2.6 + 40) * 0.045
    for r in np.unique(row):
        n_total = loop or (end - start)
        n = max(1, round(n_total / (wide * rng.uniform(0.75, 1.2))))
        cuts = np.cumsum(rng.uniform(0.6, 1.4, n))
        cuts = np.concatenate([[0], cuts / cuts[-1]]) * n_total + start
        if loop:
            cuts = cuts + (r % 2) * n_total / n / 2
            cuts = np.concatenate([cuts[:-1] - n_total, cuts, cuts[1:] + n_total])
        else:
            cuts = np.concatenate([[start - 9], cuts[1:-1], [end + 9]])
        at = row == r
        x = xs[at]
        k = np.clip(np.searchsorted(cuts, x) - 1, 0, len(cuts) - 2)
        side[at] = np.minimum(x - cuts[k], cuts[k + 1] - x)
        block[at] = (k % n if loop else k) + r * 131
    up = np.minimum(below, above)
    # Rounded corners: the distance in from both edges at once.
    r = 0.2
    a, b = np.clip(r - side, 0, None), np.clip(r - up, 0, None)
    inside = r - np.hypot(a, b)
    chips = np.clip(fbm(p * 1.9 + 11, 3), 0, 1) * 0.17 * wear
    inside = inside - chips
    face = smooth(joint * 0.3, joint + 0.1, inside)
    who = rand(block, 0, seed)
    lean_x, lean_y = rand(block, 1, seed) - 0.5, rand(block, 2, seed) - 0.5
    proud = (who - 0.5) * 0.2 + lean_x * 0.05 * np.clip(side, 0, 2) + lean_y * 0.07 * (below - above)
    rough = fbm(p * 1.3 + 5, 7, 0.64) * 0.15 + np.minimum(0, fbm(p * 1.1 + 70, 5, 0.6) + 0.2) * 0.34 * wear
    # Tool marks and pits.
    rough -= smooth(0.35, 0.6, noise(p * 7 + 3)) * 0.035
    height = (face - 1) * 0.3 + face * (proud + rough) + (1 - face) * noise(p * 6) * 0.03
    return height, block, 1 - face, who


def stone_color(p, block, mortar, height, seed=1):
    who, warm = rand(block, 5, seed), rand(block, 6, seed)
    pick = (rand(block, 7, seed) * len(STONES)).astype(int)
    color = np.stack(STONES)[pick] * (0.72 + 0.5 * who)[..., None]
    grain = fbm(p * 1.6, 5, 0.62)
    color = color * (1 + 0.42 * grain)[..., None]
    color = paint(color, tint(176, 142, 100), np.clip(warm - 0.72, 0, 1) * 1.4)
    color = paint(color, tint(66, 60, 60), mortar * 0.8)
    # Dark streaks where rain runs down.
    streak = smooth(0.05, 0.6, fbm(p * [0.75, 0.07, 0.75] + 30, 4)) * smooth(-3, 12, p[..., 1])
    return color * (1 - 0.42 * streak)[..., None]


def weather(color, gloss, p, up, hollow):
    """Moss on ledges and in the cracks, lichen, and the dark, wet, barnacled foot by the sea."""
    y = p[..., 1]
    patch = fbm(p * 0.33 + 3, 4)
    damp = smooth(17, 1, y + patch * 9)
    moss = np.clip(smooth(0.3, 0.75, up + patch * 0.55 + damp * 0.22) + hollow * smooth(0.0, 0.45, patch + damp * 0.35) * 0.5, 0, 1)
    green = mix(tint(52, 62, 34), tint(92, 98, 50), smooth(-0.4, 0.5, noise(p * 2.7))[..., None])
    color = paint(color, green, moss * 0.8)
    lichen = smooth(0.42, 0.56, fbm(p * 1.25 + 60, 4)) * smooth(4, 11, y)
    color = paint(color, tint(190, 176, 128), lichen * 0.45)
    # Sea stains: green weed, a white band of barnacles, then dark wet stone.
    line = y + fbm(p * 0.55 + 21, 4) * 1.5
    weed = smooth(3.6, 0.9, line)
    color = paint(color, tint(62, 68, 42), weed * 0.6)
    barnacle = smooth(0.12, 0.45, noise(p * 3.4)) * smooth(3.5, 2.5, line) * smooth(1.1, 1.9, line)
    color = paint(color, tint(176, 170, 152), barnacle * 0.62)
    wet = smooth(2.2, 0.5, line)
    color = color * (1 - 0.55 * wet)[..., None]
    gloss = np.maximum(gloss, wet * 0.75)
    return color, gloss


GOLD, IRON = tint(226, 160, 62), tint(62, 56, 56)


def sun_relief(x, y, radius):
    """A carved sun: a domed face in a ring, with straight and wavy rays. Gives height and where it is."""
    r = np.hypot(x, y) / radius
    a = np.arctan2(x, y)
    disc = smooth(0.44, 0.415, r)
    dome = np.sqrt(np.clip(1 - (r / 0.47) ** 2, 0, 1))
    ring = np.exp(-(((r - 0.485) / 0.028) ** 2))
    turn = a / (2 * np.pi) * 16
    k = np.round(turn)
    is_long = np.mod(k, 2) == 0
    wave = np.where(is_long, 0, np.sin((r - 0.55) * 21) * 0.035)
    across = np.abs((turn - k) / 16 * 2 * np.pi * r - wave)
    reach = np.where(is_long, 1.0, 0.86)
    width = np.clip(np.where(is_long, 0.105, 0.075) * (reach - r) / (reach - 0.54), 0, 1)
    body = (r > 0.535) & (r < reach)
    ray = np.where(body, np.clip(1 - across / np.maximum(width, 1e-4), 0, 1), 0)
    # Rings of engraving on the face.
    carved = 0.05 * np.cos(r * 62) * smooth(0.40, 0.34, r) * smooth(0.12, 0.2, r)
    petals = 0.06 * np.abs(np.sin(a * 8)) * smooth(0.12, 0.16, r) * smooth(0.4, 0.3, r)
    height = disc * (0.22 + 0.5 * dome + carved + petals) + ring * 0.42 + np.minimum(ray * 2.4, 1) * (0.14 + 0.26 * ray)
    return height, np.clip(disc + ring * 1.3 + smooth(0, 0.12, ray), 0, 1)


def planks(x, y, seed, wide=1.28):
    """Old oak boards, side by side."""
    k = np.floor(x / wide)
    f = np.mod(x, wide)
    edge = np.minimum(f, wide - f)
    who = rand(k, 3, seed)
    p = np.stack([x * 2.6 + who * 40, y * 0.2 + who * 13, k * 5.0], -1)
    grain = fbm(p, 5, 0.6)
    fine = noise(np.stack([x * 15 + grain * 2.2, y * 0.75, k * 3.0], -1))
    knots = cells(x / wide * 0.8 + who * 9, y * 0.17 + who * 5, seed)[0]
    height = (smooth(0, 0.11, edge) - 1) * 0.24 + grain * 0.05 + fine * 0.028 + (who - 0.5) * 0.1
    crack = smooth(0.5, 0.68, noise(np.stack([x * 5.5, y * 0.24, who * 31], -1)))
    height -= crack * 0.1
    color = mix(tint(104, 62, 36), tint(154, 98, 56), smooth(-0.5, 0.6, grain)[..., None]) * (0.65 + 0.6 * who)[..., None]
    color = color * (1 + 0.3 * fine)[..., None]
    color = paint(color, tint(38, 22, 16), np.clip(crack * 0.8 + smooth(0.09, 0.0, edge) + smooth(0.14, 0.05, knots) * 0.6, 0, 1))
    # Silvered by salt toward the bottom.
    color = paint(color, tint(120, 112, 104), smooth(9, -1, y + grain * 6) * 0.42)
    return height, color


# ---------- surfaces ----------
def normals_of(points):
    du = np.gradient(points, axis=1)
    dv = np.gradient(points, axis=0)
    n = np.cross(du, dv)
    return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)


DETAIL = 1.0  # less than 1 for a quick look


def size(width, height):
    return max(24, round(width * DETAIL)), max(24, round(height * DETAIL))


def grid(width, height):
    v, u = np.meshgrid(np.linspace(0, 1, height), np.linspace(0, 1, width), indexing='ij')
    return u.astype(np.float32), v.astype(np.float32)


def follow(points, t):
    """Walks along corners at an even pace. Gives the place and how far along it is."""
    points = np.asarray(points, np.float64)
    steps = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])
    at = t * steps[-1]
    return np.stack([np.interp(at, steps, points[:, i]) for i in range(points.shape[1])], -1), at


class Part:
    def __init__(self, name, points, color, gloss, coarse, atlas='gate', group='gate'):
        self.name, self.points = name, points.astype(np.float32)
        self.normals = normals_of(self.points).astype(np.float32)
        self.color = np.clip(color, 0.002, 0.95).astype(np.float32)
        self.gloss = np.clip(gloss, 0, 1).astype(np.float32)
        self.coarse, self.atlas, self.group = coarse, atlas, group

    @property
    def shape(self):
        return self.points.shape[:2]


def finish(name, base, out, height, color, gloss, coarse, hollow=0, mossy=True, **kw):
    points = base + out * height[..., None]
    n = normals_of(points)
    is_flipped = np.sum(n * out, -1).mean() < 0
    if is_flipped:  # so that the front of every grid is the side that shows
        points, color, gloss = points[:, ::-1], color[:, ::-1], gloss[:, ::-1]
        hollow = hollow if np.isscalar(hollow) else hollow[:, ::-1]
        n = -n[:, ::-1]
    if mossy:
        color, gloss = weather(color, gloss, points, n[..., 1], hollow)
    part = Part(name, points, color, gloss, coarse, **kw)
    part.is_flipped = is_flipped
    return part


OPEN, SPRING = 9.0, 14.0  # half the width of the way through, and where the arch starts to curve
TOWER_X, TOWER_Z = 16.6, -0.4


def tower_radius(y):
    r = 5.35 + 0.95 * smooth(12, -3, y) + 0.35 * np.exp(-(((y - 21.4) / 0.42) ** 4))
    return r + 0.95 * smooth(28.4, 30.6, y)


def tower(side):
    # Only the part that can be seen from the way in, a little past halfway round.
    w, h = size(570, 960)
    u, v = grid(w, h)
    a = mix(-1.95, 1.95, u)
    y = mix(-3.0, 33.0, v)
    r = tower_radius(y)
    out = np.stack([np.sin(a), 0 * a, np.cos(a)], -1)
    base = np.stack([side * TOWER_X + np.sin(a) * r, y, TOWER_Z + np.cos(a) * r], -1)
    p = base
    height, block, mortar, _ = masonry(a * 5.6, y, seed=11 if side < 0 else 23)
    color = stone_color(p, block, mortar, height, 3)
    band = np.exp(-(((y - 21.4) / 0.42) ** 4))
    height = mix(height, 0.05 * noise(p * 2), band)
    color = paint(color, tint(156, 142, 124) * 0.9, band * 0.7)
    # Little arches under the overhanging top.
    k = np.mod(a * 5.6 / 1.7, 1) - 0.5
    pocket = smooth(0.36, 0.28, np.hypot(k, np.clip(y - 29.2, 0, None) * 0.7)) * smooth(27.8, 28.2, y) * smooth(30, 29.8, y)
    height -= pocket * 0.75
    color = color * (1 - 0.35 * pocket)[..., None]
    gloss = np.zeros_like(y)
    # Two narrow windows, lit from inside. `gloss` over 1 marks them for now.
    glow = np.zeros_like(y)
    for wy, wa in ((24.6, 0.12), (9.2, 0.5)):
        x = (a - side * -wa) * 5.4
        yy = y - wy
        slit = np.maximum(np.abs(x) / 0.62, np.where(yy > 0.9, np.hypot(x / 0.62, (yy - 0.9) / 0.75), np.abs(yy) / 1.6))
        frame = smooth(1.75, 1.6, slit)
        height = mix(height, 0.16, frame)
        color = paint(color, tint(160, 146, 126) * 0.85, frame * 0.7)
        cut = smooth(1.06, 0.94, slit)
        height = mix(height, -0.85, cut)
        glow = np.maximum(glow, cut)
    part = finish(f'tower{side}', base, out, height, color, gloss, (34, 46), hollow=mortar)
    part.glow = glow
    return part


def wall():
    w, h = size(640, 600)
    u, v = grid(w, h)
    x = mix(-12.4, 12.4, u)
    # It starts under the ring of the arch, so the way through stays clear.
    low = SPRING - 1 + np.sqrt(np.clip((OPEN + 2.0) ** 2 - x**2, 0, None))
    y = mix(low, 32.6, v)
    base = np.stack([x, y, np.full_like(x, 2.6)], -1)
    out = np.zeros_like(base)
    out[..., 2] = 1
    height, block, mortar, _ = masonry(x, y, seed=5)
    color = stone_color(base, block, mortar, height, 9)
    # A ledge under the battlements, and a row of dentils below it.
    ledge = smooth(29.0, 29.12, y) * smooth(30.5, 30.38, y)
    height = mix(height, 0.75 + 0.05 * noise(base * 2), ledge)
    dent = smooth(28.05, 28.15, y) * smooth(29.0, 28.95, y) * smooth(0.27, 0.2, np.abs(np.mod(x / 1.5, 1) - 0.5))
    height = mix(height, 0.5, dent)
    color = paint(color, tint(158, 144, 124) * 0.9, np.maximum(ledge, dent) * 0.6)
    return finish('wall', base, out, height, color, np.zeros_like(x), (36, 30), hollow=mortar)


def around_opening(half, foot=-3.0, bend=None, steps=400):
    """Up one side of the way through, over the arch and down the other side."""
    a = np.linspace(np.pi, 0, steps)
    arc = np.stack([np.cos(a) * half, SPRING + np.sin(a) * half], -1)
    return np.concatenate([[[-half, foot]], arc, [[half, foot]]])


def arch():
    """The ring of wedge stones around the way through, and the short passage up to the doors."""
    w, h = size(1380, 256)
    u, v = grid(w, h)
    line, s = follow(around_opening(1.0 * OPEN), u)
    dx, dy = line[..., 0], np.clip(line[..., 1] - SPRING, 0, None)
    far = np.hypot(dx, dy)
    ox, oy = dx / far, dy / far
    # From the passage, around the front edge, and out to the wall.
    side, along = follow([[0, 0.3], [0, 3.3], [0.35, 3.72], [2.35, 3.8], [2.7, 3.45], [2.75, 2.4]], v)
    out_by, z = side[..., 0], side[..., 1]
    base = np.stack([line[..., 0] + ox * out_by, line[..., 1] + oy * out_by, z], -1)
    n = normals_of(base)
    n *= np.sign(np.mean(n[h // 2, w // 2] * np.array([0, -1, 1])))
    total = s.max()
    count = 35
    k = np.floor(s / total * count)
    f = np.mod(s / total * count, 1) * total / count
    p = base
    edge = np.minimum(f, total / count - f) + noise(p * 1.4) * 0.06 - np.clip(fbm(p * 1.7, 3), 0, 1) * 0.12
    # Alternate stones have a second joint, so it reads as built and not cast.
    split = np.where(np.mod(k, 2) == 0, np.abs(along - 1.6), 9.0)
    edge = np.minimum(edge, split + noise(p * 1.6) * 0.04)
    face = smooth(0.02, 0.14, edge)
    who = rand(k, 1, 77)
    is_key = k == count // 2
    height = (face - 1) * 0.2 + face * ((who - 0.5) * 0.12 + fbm(p * 1.3, 7, 0.64) * 0.13 + np.minimum(0, fbm(p * 1.1 + 33, 5, 0.6) + 0.2) * 0.3) + is_key * smooth(2.8, 3.4, along) * 0.45 * face
    # A rounded molding along the outer edge.
    height += np.exp(-(((along - 5.2) / 0.2) ** 2)) * 0.18 - np.exp(-(((along - 4.75) / 0.12) ** 2)) * 0.13
    color = stone_color(p, k * 7, 1 - face, height, 15) * 1.1
    return finish('arch', base, n, height, color, np.zeros_like(u), (110, 15), hollow=1 - face)


def passage():
    """The deeper, wider hall behind the doors."""
    w, h = size(600, 144)
    u, v = grid(w, h)
    line, s = follow(around_opening(OPEN + 1.3), u)
    z = mix(0.4, -13.0, v)
    ox, oy = -line[..., 0], -np.clip(line[..., 1] - SPRING, 0, None)
    far = np.hypot(ox, oy)
    out = np.stack([ox / far, oy / far, 0 * ox], -1)
    base = np.stack([line[..., 0], line[..., 1], z], -1)
    height, block, mortar, _ = masonry(z * 1.0, s, seed=31, tall=1.6, wide=2.8)
    ribs = np.exp(-(((np.mod(z + 1.2, 4.2) - 2.1) / 0.5) ** 4))
    height = mix(height, 0.6 + noise(base) * 0.04, ribs)
    color = stone_color(base, block, mortar, height, 19)
    return finish('passage', base, out, height, color, np.zeros_like(u), (64, 14), hollow=mortar)


SUN_Y, SUN_R = 11.6, 5.6


def door(side):
    """One leaf, with its hinge at x = 0. A sun is split between the two leaves."""
    w, h = size(400, 1040)
    u, v = grid(w, h)
    x = u * OPEN  # from the hinge
    top = SPRING + np.sqrt(np.clip(OPEN**2 - (OPEN - x) ** 2, 0, None))
    top = np.maximum(top, SPRING + 0.05)
    y = mix(-3.0, top, v)
    height, color = planks(x + 0.0, y, 3 if side < 0 else 8)
    gloss = np.full_like(x, 0.12)
    metal = np.zeros_like(x)
    p = np.stack([x * side, y, x * 0], -1)
    hammered = noise(p * 2.4) * 0.03 + noise(p * 6) * 0.015
    # Iron: a border, and long straps that end in points.
    rim = np.minimum(np.minimum(top - y, 9 * (1 - u)), x + 0.15)
    arch_rim = np.where(y > SPRING, OPEN - np.hypot(OPEN - x, y - SPRING), rim)
    rim = np.minimum(rim, arch_rim)
    strap = smooth(0.62, 0.52, rim)
    for sy in (2.6, 19.4):
        half = 0.62 * (1 - 0.35 * x / 9) + 0.32 * np.exp(-(((x - 7.6) / 0.5) ** 2))
        strap = np.maximum(strap, smooth(half, half - 0.1, np.abs(y - sy)) * smooth(8.5, 8.4, x))
    metal = np.maximum(metal, strap)
    height = mix(height, 0.3 + hammered, strap)
    # Nails.
    def nails(cx, cy, r):
        d = np.hypot(cx, cy) / r
        return np.sqrt(np.clip(1 - d**2, 0, 1))
    nail = nails(np.mod(x, 1.28) - 0.64, np.where(np.abs(y - 2.6) < 0.7, y - 2.6, np.where(np.abs(y - 19.4) < 0.7, y - 19.4, 9)), 0.24) * (x < 8.3)
    nail = np.maximum(nail, nails(np.mod(x, 1.28) - 0.64, np.mod(y - 0.2, 2.4) - 1.2, 0.17) * (rim > 0.8))
    nail = np.maximum(nail, nails(rim - 0.31, np.mod(y, 1.5) - 0.75, 0.17) * (y < SPRING) * (u > 0.5))
    height += nail * 0.2
    metal = np.maximum(metal, smooth(0, 0.3, nail))
    rust = smooth(0, 0.5, fbm(p * 1.1 + 9, 4))
    color = paint(color, mix(IRON, tint(96, 60, 40), (rust * 0.6)[..., None]), metal)
    gloss = np.maximum(gloss, metal * (0.6 - 0.3 * rust))
    # A ring to pull it by.
    rx, ry = x - 7.35, y - 4.7
    hoop = np.sqrt(np.clip(1 - ((np.hypot(rx, ry) - 0.86) / 0.17) ** 2, 0, 1))
    boss = np.sqrt(np.clip(1 - (np.hypot(rx, ry - 0.95) / 0.42) ** 2, 0, 1))
    pull = np.maximum(hoop, boss)
    height += pull * 0.42
    color = paint(color, GOLD * 0.8, smooth(0, 0.2, pull))
    gloss = mix(gloss, 0.9, smooth(0, 0.2, pull))
    sun_h, sun_on = sun_relief(OPEN - x, y - SUN_Y, SUN_R)
    plate = smooth(1.06, 1.045, np.hypot(OPEN - x, y - SUN_Y) / SUN_R)
    height = mix(height, 0.34 + hammered, plate)
    color = paint(color, IRON * 0.8, plate)
    gloss = mix(gloss, 0.45, plate)
    height = height + sun_h * 1.05
    worn = smooth(-0.35, 0.5, fbm(p * 1.5 + 4, 4))
    gold = mix(tint(150, 92, 38), GOLD, worn[..., None])
    color = paint(color, gold, sun_on)
    gloss = mix(gloss, 0.95, sun_on)
    base = np.stack([-side * x, y, np.zeros_like(x)], -1)
    out = np.zeros_like(base)
    out[..., 2] = 1
    if side > 0:  # keep the grid running left to right
        flip = lambda g: g[:, ::-1]
        base, height, color, gloss = flip(base), flip(height), flip(color), flip(gloss)
    part = finish(f'door{side}', base, out, height, color, gloss, (30, 56), mossy=False, group=f'door{side}')
    low = smooth(2.4, 0.6, part.points[..., 1] + fbm(part.points * 0.8, 3))
    part.color *= (1 - 0.55 * low)[..., None]
    part.gloss = np.maximum(part.gloss, low * 0.6)
    return part


def door_edge(side):
    w, h = size(24, 520)
    u, v = grid(w, h)
    y = mix(-3.0, SPRING + OPEN, v)
    base = np.stack([np.full_like(u, -side * OPEN), y, mix(0.3, -0.9, u) if side < 0 else mix(-0.9, 0.3, u)], -1)
    out = np.zeros_like(base)
    out[..., 0] = -side
    grain = fbm(np.stack([u * 3, y * 0.4, u * 0], -1), 4)
    color = mix(tint(80, 48, 30), tint(120, 76, 46), smooth(-0.4, 0.4, grain)[..., None])
    return finish(f'edge{side}', base, out, grain * 0.04, color, np.full_like(u, 0.1), (3, 20), mossy=False, group=f'door{side}')


def capped(name, center, half, up, turn=0.0, seed=1, dots=(150, 90), coarse=(17, 8), rough=1.0, round_by=0.28, dome=0.0, kind='block', **kw):
    """A block or a boulder: once around, up the sides and in to the middle of the top."""
    w, h = size(*dots)
    u, v = grid(w, h)
    a = -u * 2 * np.pi + np.pi
    hx, hz = half
    # A box with soft corners, or an ellipse for boulders.
    power = 9.0 if kind == 'block' else 2.3
    c, s = np.cos(a), np.sin(a)
    r = (np.abs(c) ** power + np.abs(s) ** power) ** (-1 / power)
    if kind == 'block':
        prof = [[1, 0], [1, 1 - round_by / up], [1 - round_by * 0.4, 1 - round_by * 0.25 / up], [1 - round_by, 1], [0, 1 + dome]]
    else:
        t = np.linspace(0, np.pi / 2, 24)
        prof = np.stack([np.cos(t) ** 0.8, np.sin(t) ** 0.85], -1)
        prof = np.concatenate([[[1.02, -0.3]], prof])
    line, _ = follow(prof, v)
    lx, lz = c * r * hx * line[..., 0], s * r * hz * line[..., 0]
    ct, st = np.cos(turn), np.sin(turn)
    base = np.stack([center[0] + lx * ct + lz * st, center[1] + line[..., 1] * up, center[2] - lx * st + lz * ct], -1)
    n = normals_of(base)
    mid = np.array([center[0], center[1] + up * 0.3, center[2]])
    n *= np.sign(np.sum(n * (base - mid), -1).mean())
    # Meets itself without a seam, since the noise is read in space.
    q = base + seed * 7.3
    if kind == 'block':
        height = fbm(q * 1.2, 6, 0.58) * 0.17 * rough - np.clip(fbm(q * 0.8, 3) - 0.1, 0, 1) * 0.5 * rough
        color = stone_color(q, np.full(u.shape, seed), 0 * u, height, 4)
    else:
        big = max(hx, hz, up)
        high = line[..., 1] * 2.2 + noise(q * 0.4) * 0.15
        t = smooth(0.92, 0.98, u)
        height = 0
        for count, step, much in ((5, 1.0, 0.42), (12, 2.4, 0.2), (30, 6.0, 0.07)):
            height = height + much * mix(facets(u * count, high * step, seed, 1.4)[0], facets((u - 1) * count, high * step, seed, 1.4)[0], t)
        height = (height + fbm(q * 1.2, 6, 0.62) * 0.07) * big * rough
        color = rock_color(q, 0 * u)
    height = height * smooth(1.0, 0.9, v)
    return finish(name, base, n, height, color, 0 * u, coarse, **kw)


def rock_color(p, crack):
    layer = noise(np.stack([p[..., 0] * 0.03, p[..., 1] * 0.55 + p[..., 0] * 0.05 + noise(p * 0.12) * 0.9, p[..., 2] * 0.03], -1))
    color = mix(tint(96, 84, 80), tint(152, 130, 110), smooth(-0.6, 0.6, layer)[..., None])
    grain = fbm(p * 1.1, 6, 0.62)
    color = color * (1 + 0.5 * grain)[..., None]
    color = paint(color, tint(150, 104, 72), smooth(0.15, 0.55, fbm(p * 0.21 + 50, 3)) * 0.45)
    return paint(color, tint(40, 36, 38), crack * 0.75)


def cliff(side):
    """A sea cliff that starts behind a tower and curves around toward the camera."""
    w, h = size(2016, 700)
    u, v = grid(w, h)
    path = np.array([[19.5, -3.5], [26, -2], [38, -5], [54, -4], [72, 3], [92, 16], [112, 36], [126, 60]], float)
    # A smooth curve through the corners.
    t = np.linspace(0, 1, 800)
    line, _ = follow(path, t)
    k = np.hanning(121)
    k /= k.sum()
    pad = np.concatenate([np.repeat(line[:1], 60, 0), line, np.repeat(line[-1:], 60, 0)])
    line = np.stack([np.convolve(pad[:, i], k, 'valid') for i in range(2)], -1)
    along, s = follow(line, u)
    tangent = np.gradient(along, axis=1)
    tangent /= np.linalg.norm(tangent, axis=-1, keepdims=True)
    front = np.stack([-tangent[..., 1], tangent[..., 0]], -1)
    seed = 3.0 if side < 0 else 41.0
    s1 = s[0]
    q1 = np.stack([s1 * 0.035, 0 * s1 + seed, 0 * s1], -1)
    tall = 31 + 14 * smooth(5, 60, s1) + 15 * fbm(q1 * 1.2, 3) + 5 * noise(q1 * 6)
    tall = np.maximum(tall, 15) * (0.8 + 0.2 * smooth(0, 14, s1))
    # Up the face, over the edge and back across the top.
    face = np.clip(v / 0.8, 0, 1)
    over = np.clip((v - 0.8) / 0.2, 0, 1)
    y = mix(-4.0, tall[None], face)
    back = face * (4 + 0.1 * tall[None]) + over**1.4 * 20
    y = y + over * (1 - over) * 5
    base = np.stack([along[..., 0] - front[..., 0] * back, y, along[..., 1] - front[..., 1] * back], -1)
    n = np.stack([front[..., 0], 0 * u + over * 1.2 + 0.1, front[..., 1]], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    p = base + [seed * 9, 0, seed * 5]
    strat = np.stack([s * 0.045 + seed, y * 0.05, 0 * s], -1)
    # Buttresses and gullies.
    big = ridged(np.stack([s * 0.05 + seed, y * 0.012, 0 * s + 2.0], -1), 3)
    height = (big - 0.35) * 10
    # Upright slabs that split off at different depths, with sharp steps between them.
    wx, wy = noise(p * 0.2) * 0.12 + noise(p * 0.9) * 0.025, noise(p * 0.2 + 9) * 0.12 + noise(p * 0.8 + 9) * 0.02
    slab, crack = facets(s * 0.13 + wx, y * 0.034 + wy + seed, 5, 1.5)
    mid, crack2 = facets(s * 0.36 + wx * 2, y * 0.12 + wy * 2, 15, 1.6)
    small, _ = facets(s * 0.95 + wx * 4, y * 0.42 + wy * 4, 25, 1.7)
    tiny, _ = facets(s * 2.3 + wx * 6, y * 1.2 + wy * 6, 35, 1.7)
    height += slab * 5.2 + mid * 2.3 + small * 0.85 + tiny * 0.3
    crack *= smooth(-0.2, 0.3, noise(p * 0.2 + 30))
    crack2 *= smooth(0, 0.5, noise(p * 0.3 + 60))
    height -= crack * 0.7 + crack2 * 0.25
    # Beds of harder stone stick out as ledges.
    bed = y * 0.23 + noise(strat * 2.2) * 0.7 + slab * 1.6
    saw = np.mod(bed, 1)
    height += (smooth(0, 0.16, saw) * (1 - 0.62 * saw) - 0.5) * 1.7 * (0.5 + 0.5 * noise(strat * 5 + 8))
    thin = np.mod(y * 1.15 + noise(p * 0.3) * 1.6, 1)
    height += (smooth(0, 0.3, thin) * (1 - 0.6 * thin) - 0.5) * 0.2
    height += fbm(p * 0.42, 7, 0.62) * 0.75
    # Undercut by the waves, then spread out on the sea floor.
    height += -1.7 * np.exp(-(((y - 1.4) / 1.5) ** 2)) + 3.0 * smooth(0.4, -4, y)
    height *= mix(1, 0.35, over) * smooth(-0.02, 0.05, u) ** 0.5
    color = rock_color(p, np.maximum(crack, crack2 * 0.7))
    turf = over
    points_x = base.copy()
    if side < 0:
        points_x[..., 0] *= -1
        n[..., 0] *= -1
        base = points_x
    part = finish(f'cliff{side}', base, n, height, color, 0 * u, (180, 60), hollow=np.maximum(crack, crack2) * 0.6, atlas='cliff')
    turf = turf[:, ::-1] if part.is_flipped else turf
    grass = smooth(0.1, 0.6, turf + 0.3 * noise(part.points * 0.4)) * 0.85
    part.color = paint(part.color, tint(62, 74, 38), grass).astype(np.float32)
    return part


def stack(index, radius, tall):
    """A lone pillar of rock in the sea."""
    w, h = size(1000, 420)
    u, v = grid(w, h)
    a = -u * 2 * np.pi
    seed = 60 + index * 17
    c, s = np.cos(a), np.sin(a)
    around = np.stack([c * 1.1 + seed, s * 1.1, 0 * a], -1)
    line, _ = follow([[1.35, -4], [1.02, 1.0], [0.96, 0.35 * tall], [0.8, 0.8 * tall], [0.62, 0.97 * tall], [0.3, tall * 1.03], [0, tall * 1.06]], v)
    r = line[..., 0] * radius * (1 + 0.32 * noise(around))
    y = line[..., 1] + noise(np.stack([c + seed, s, 0 * a], -1)) * tall * 0.16 * smooth(0.5, 0.9, v) * smooth(1.0, 0.9, v)
    base = np.stack([c * r + tall * 0.07 * (y / tall) ** 2, y, s * r], -1)
    n = np.stack([c, 0 * a + smooth(0.8, 1, v) * 2, s], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    p = base + seed
    # A whole number of faces around the rock, so that the ends meet.
    def ringed(count, up, k):
        turn = u * count
        first, c1 = facets(turn, y * up + noise(p * 0.2) * 0.1, k, 1.5)
        again, c2 = facets(turn - count, y * up + noise(p * 0.2) * 0.1, k, 1.5)
        t = smooth(0.94, 0.985, u)
        return mix(first, again, t), mix(c1, c2, t)
    slab, crack = ringed(7, 0.04, 5)
    mid, _ = ringed(20, 0.13, 15)
    small, _ = ringed(52, 0.45, 25)
    step = slab
    height = slab * 3.6 + mid * 1.9 + small * 0.75 - crack * 0.6
    bed = y * 0.26 + noise(p * 0.08) * 1.2 + step
    saw = np.mod(bed, 1)
    height += (smooth(0, 0.16, saw) * (1 - 0.62 * saw) - 0.5) * 1.9
    height += fbm(p * 0.42, 7, 0.62) * 0.7
    height += -1.5 * np.exp(-(((y - 1.4) / 1.4) ** 2))
    height *= smooth(1.0, 0.9, v)
    color = rock_color(p, crack)
    part = finish(f'stack{index}', base, n, height, color, 0 * u, (84, 48), hollow=crack * 0.5, atlas='cliff', group=f'stack{index}')
    top = smooth(0.35, 0.75, part.normals[..., 1]) * smooth(0.5 * tall, 0.8 * tall, part.points[..., 1])
    part.color = paint(part.color, tint(66, 78, 38), top * 0.8).astype(np.float32)
    return part


def stone_list():
    """What to call to make each of the small stones."""
    jobs = []
    rng = np.random.default_rng(12)
    # Battlements on the towers, only where they can be seen.
    for side in (-1, 1):
        for i, a in enumerate(np.linspace(-1.55, 1.55, 6)):
            r = 5.95
            at = (side * TOWER_X + np.sin(a) * r, 32.4, TOWER_Z + np.cos(a) * r)
            jobs.append((capped, (f'merlon{side}{i}', at, (1.02, 0.6), 2.9 + rng.uniform(-0.35, 0.25)), dict(turn=a, seed=i + 9 * (side + 2), dots=(140, 80))))
    for i, x in enumerate((-7.6, -3.8, 0, 3.8, 7.6)):
        jobs.append((capped, (f'merlonw{i}', (x, 32.0, 2.3), (1.15, 0.62), 2.6 + rng.uniform(-0.4, 0.2)), dict(seed=40 + i, dots=(140, 80))))
    # Fallen rock around the feet of the towers.
    fallen = [
        (12.6, 6.6, 1.7, 1.4, 1.5), (15.4, 8.0, 2.7, 2.0, 2.5), (19.4, 7.4, 3.0, 2.4, 3.8),
        (23.4, 5.4, 3.6, 3.0, 6.2), (20.8, 10.6, 1.9, 1.5, 1.4), (28.0, 6.2, 3.2, 2.6, 3.0), (25.2, 10.4, 1.5, 1.7, 1.0),
    ]
    for side in (-1, 1):
        for i, (x, z, sx, sz, up) in enumerate(fallen):
            j = 1 + rng.uniform(-0.18, 0.18)
            jobs.append((capped, (f'boulder{side}{i}', (side * x * (1 + 0.02 * side), -0.9, z * j), (sx * j, sz), up * j), dict(turn=rng.uniform(0, 3), seed=80 + i + side * 11, dots=(180, 90), coarse=(21, 11), kind='boulder', round_by=0.4, atlas='cliff')))
    return jobs


def _make(job):
    global DETAIL
    make, args, extra, DETAIL = job
    return make(*args, **extra)


def everything(detail=1.0):
    from multiprocessing import Pool

    jobs = [(cliff, (-1,), {}), (cliff, (1,), {}), (stack, (0, 9, 34), {}), (stack, (1, 6.5, 22), {})]
    jobs += [(tower, (-1,), {}), (tower, (1,), {}), (wall, (), {}), (arch, (), {}), (passage, (), {})]
    jobs += [(make, (side,), {}) for make in (door, door_edge) for side in (-1, 1)] + stone_list()
    with Pool(4) as pool:
        return pool.map(_make, [(*job, detail) for job in jobs], chunksize=1)
