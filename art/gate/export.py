"""Turns what light.py baked into the pictures and shapes that the page loads.

    python export.py <folder from light.py> <assets/gate>
"""
import json
import pickle
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFile

import shapes
from shapes import smooth

ImageFile.MAXBLOCK = 2**24
SIZES = {'gate': 2048, 'cliff': 2048}
# Where the lone pillars stand past the gate: which one, x, z, size and turn.
PILLARS = [(0, -44, -48, 0.85, 0.0), (1, 36, -64, 1.0, 1.9), (0, 60, -96, 1.2, 2.6), (1, -36, -100, 1.25, 4.0), (0, -80, -108, 1.35, 5.1)]
SHORE = {'x': -150, 'z': -130, 'w': 300, 'd': 210}


def blur(a, sigma, axis):
    n = max(1, int(sigma * 3))
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / max(sigma, 1e-3)) ** 2)
    k /= k.sum()
    pad = [(0, 0)] * a.ndim
    pad[axis] = (n, n)
    # Mirrored through the edge, so the edges themselves stay put.
    wide = np.pad(a, pad, mode='reflect', reflect_type='odd')
    return np.apply_along_axis(lambda line: np.convolve(line, k, 'valid'), axis, wide)


def coarse(part):
    across, down = part.coarse
    h, w = part.shape
    p = blur(part.points.astype(np.float64), h / down * 0.3, 0)
    rows = np.linspace(0, h - 1, down).round().astype(int)
    p = blur(p[rows], w / across * 0.3, 1)
    cols = np.linspace(0, w - 1, across).round().astype(int)
    return p[:, cols], rows, cols


def to_bytes(a):
    return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)


def spread(atlas, baked, values, channels):
    full = [b for p, b in baked['parts'] if p.atlas == atlas][0][2]
    picture = np.zeros((full[1], full[0], channels), np.float32)
    for part, (x, y, _) in baked['parts']:
        if part.atlas != atlas:
            continue
        h, w = part.shape
        gap = 4 if full[0] >= SIZES[atlas] else 1
        picture[y - gap : y + h + gap, x - gap : x + w + gap] = np.pad(values(part), ((gap, gap), (gap, gap), (0, 0)), mode='edge')
    return picture


def save(target, name, kind, picture, **how):
    picture.save(target / f'{name}.{kind}', **how)
    if name.startswith('cliff'):
        # Phones get the cliffs at half the size, since they only see a little of them.
        small = picture.resize((picture.width // 2, picture.height // 2), Image.LANCZOS)
        small.save(target / f'{name}-small.{kind}', **how)


def main(source, target):
    target.mkdir(parents=True, exist_ok=True)
    baked = pickle.load(open(source / 'baked.pickle', 'rb'))
    about = {'parts': [], 'light': {}, 'pillars': PILLARS, 'shore': SHORE}
    chunks, at = [], 0
    for part, (x, y, size) in baked['parts']:
        p, rows, cols = coarse(part)
        low, high = p.min((0, 1)), p.max((0, 1))
        chunk = np.round((p - low) / np.maximum(high - low, 1e-6) * 65535).astype('<u2')
        about['parts'].append({
            'name': part.name, 'atlas': part.atlas, 'group': part.group, 'across': len(cols), 'down': len(rows), 'at': at,
            'low': [round(float(v), 3) for v in low], 'high': [round(float(v), 3) for v in high],
            'uv': [round(float(v), 5) for v in ((x + 0.5) / size[0], (y + 0.5) / size[1], (part.shape[1] - 1) / size[0], (part.shape[0] - 1) / size[1])],
        })
        chunks.append(chunk.tobytes())
        at += chunk.size
    (target / 'shapes.bin').write_bytes(b''.join(chunks))

    for atlas in SIZES:
        # Color, and light from three places: the moon, the lanterns and the dawn.
        color = spread(atlas, baked, lambda p: p.color, 3)
        glow = spread(atlas, baked, lambda p: getattr(p, 'glow', np.zeros(p.shape))[..., None], 1)
        light = np.stack([baked['light'][atlas, c] for c in range(3)], -1)
        top = np.percentile(light.reshape(-1, 3), 99.8, axis=0)
        about['light'][atlas] = [round(float(v), 3) for v in top]
        # Rock is dark, so it's kept brighter in the file for finer steps.
        save(target, f'{atlas}-color', 'webp', Image.fromarray(to_bytes((color * 1.6) ** (1 / 2.2))), quality=82, method=6)
        save(target, f'{atlas}-light', 'jpg', Image.fromarray(to_bytes((light / top) ** 0.5)), quality=82, subsampling=0, optimize=True)
        def bumps(part):
            n = part.normals
            # Lit windows are marked with a shine past the top of the scale.
            shine = part.gloss * 0.8
            return np.stack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, shine], -1)
        bump = np.maximum(spread(atlas, baked, bumps, 3), glow * [0, 0, 1])
        half = Image.fromarray(to_bytes(bump))
        half = half.resize((half.width // 2, half.height // 2), Image.LANCZOS)
        save(target, f'{atlas}-bump', 'jpg', half, quality=82, subsampling=0, optimize=True)

    # How far each spot of the sea is from the nearest rock, for the foam.
    w, d = 640, 448
    near = np.full((d, w), 99.0, np.float32)
    points = []
    for part, _ in baked['parts']:
        if part.group.startswith('door'):
            continue
        p = part.points[::2, ::2].reshape(-1, 3)
        p = p[np.abs(p[:, 1]) < 0.5]
        if part.name.startswith('stack'):
            for which, px, pz, much, turn in PILLARS:
                if part.name == f'stack{which}':
                    c, s = np.cos(turn), np.sin(turn)
                    points.append(np.stack([px + much * (p[:, 0] * c + p[:, 2] * s), pz + much * (-p[:, 0] * s + p[:, 2] * c)], -1))
        else:
            points.append(p[:, [0, 2]])
    dots = np.concatenate(points)
    spot = ((dots - [SHORE['x'], SHORE['z']]) / [SHORE['w'], SHORE['d']] * [w, d]).astype(int)
    ok = (spot >= 0).all(1) & (spot[:, 0] < w) & (spot[:, 1] < d)
    is_rock = np.zeros((d, w), bool)
    is_rock[spot[ok, 1], spot[ok, 0]] = True
    ys, xs = np.nonzero(is_rock)
    step = np.array([SHORE['w'] / w, SHORE['d'] / d])
    reach = 20
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            far = np.hypot(dx * step[0], dy * step[1])
            if far > 9:
                continue
            a, b = ys + dy, xs + dx
            ok = (a >= 0) & (a < d) & (b >= 0) & (b < w)
            near[a[ok], b[ok]] = np.minimum(near[a[ok], b[ok]], far)
    Image.fromarray(to_bytes(near / 9)).save(target / 'shore.webp', quality=90)
    (target / 'shapes.json').write_text(json.dumps(about, separators=(',', ':')) + '\n')
    for file in sorted(target.iterdir()):
        print(file.name, file.stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]))
