"""Turns a frame from Blender into the picture that's shown: exposure, glow and beams."""

import numpy as np
import OpenEXR
from scipy.ndimage import gaussian_filter, map_coordinates, zoom


def read(path):
    """Color (premultiplied and linear), how solid, and the chest's front."""
    layers = {}
    with OpenEXR.File(path) as file:
        for part in file.parts:
            for name, channel in part.channels.items():
                layers[name.split(".")[1]] = np.asarray(channel.pixels, np.float32)
    color, front = layers["Combined"], layers["front"]
    return color[..., :3], np.clip(color[..., 3], 0, 1), np.clip(front, 0, 1)


def film_curve(color):
    """Bright colors go to white slowly and stay warm. It's the curve the island uses (ACES)."""
    into = np.array([[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]], np.float32)
    back = np.array([[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]], np.float32)
    x = color @ into.T
    x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081)
    x = np.clip(x @ back.T, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.maximum(x, 1e-6) ** (1 / 2.4) - 0.055)


def beams(bright, source, reach=1.0, steps=90):
    """Smears what's bright away from the source, so light streams around whatever is in the way."""
    small = zoom(bright, (0.25, 0.25, 1), order=1)
    h, w = small.shape[:2]
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    sx, sy = source[0] * w, source[1] * h
    total = np.zeros_like(small)
    weight = 0.0
    for i in range(steps):
        pull = 1 - reach * i / steps
        share = 0.98**i
        at = [sy + (y - sy) * pull, sx + (x - sx) * pull]
        for k in range(3):
            total[..., k] += share * map_coordinates(small[..., k], at, order=1, mode="constant")
        weight += share
    total = gaussian_filter(total / weight, (1, 1, 0))
    return zoom(total, (bright.shape[0] / h, bright.shape[1] / w, 1), order=1)


def glow_of(path, exposure=1.0, glow=1.0, beam=0.0, source=(0.5, 0.5)):
    """What the bright parts add around them."""
    color, solid, _ = read(path)
    size = color.shape[0]
    light = np.minimum(np.maximum(color * exposure - 0.9 * solid[..., None], 0), 14)
    halo = sum(
        share * gaussian_filter(light, (size * width, size * width, 0))
        for width, share in ((0.006, 0.26), (0.02, 0.17), (0.055, 0.13))
    ) * glow * np.array([1, 0.72, 0.42], np.float32)
    if beam:
        halo = halo + beam * beams(np.minimum(light, 5), source) * np.array([1, 0.66, 0.34], np.float32)
    return halo


def develop(path, exposure=1.0, halo=None, **look):
    """`halo` is the glow, if it has been worked out already."""
    color, solid, front = read(path)
    color = color * exposure
    if halo is None:
        halo = glow_of(path, exposure, **look)
    # The glow lies on top of the chest and, where there's no chest, on top of the page.
    solid3 = solid[..., None]
    surface = color / np.maximum(solid3, 1e-4)
    shown = film_curve(surface * 0.92 + halo) * solid3 + film_curve(halo * 1.15) * (1 - solid3)
    return np.clip(shown, 0, 1), solid, front
