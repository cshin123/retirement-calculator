"""Makes assets/island/foam.webp, a picture of sea foam that repeats without a seam.

Red is the wide lace that breaking waves leave behind, green is a finer one, and blue is soft
patches that say where there is more of it. The lace doubles as the light that ripples on the sand.

    pip install numpy scipy pillow && python3 art/island/foam.py
"""
import pathlib

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

SIZE = 1024
rng = np.random.default_rng(5)
yy, xx = np.mgrid[0:SIZE, 0:SIZE] / SIZE


def noise(cells, octaves=4):
    """Soft noise that repeats, from 0 to 1."""
    total = np.zeros((SIZE, SIZE))
    for o in range(octaves):
        rough = rng.normal(size=(SIZE, SIZE))
        soft = gaussian_filter(rough, SIZE / (cells * 2**o) / 2.6, mode='wrap')
        total += soft / soft.std() * 0.5**o
    return np.clip(0.5 + total / total.std() * 0.2, 0, 1)


def lace(cells, warp, thin):
    """Thin walls between bubbles of many sizes, pulled about by the water."""
    points = rng.random((cells, 2))
    # Bubbles crowd together in some places.
    crowd = noise(5, 2)
    keep = crowd[(points[:, 1] * SIZE).astype(int), (points[:, 0] * SIZE).astype(int)] > rng.random(cells) * 0.9
    tree = cKDTree(points[keep], boxsize=1)
    u, v = xx + (noise(7) - 0.5) * warp, yy + (noise(7) - 0.5) * warp
    d, _ = tree.query(np.dstack([u % 1, v % 1]).reshape(-1, 2), k=3, workers=-1)
    wall = ((d[:, 1] - d[:, 0]) * np.sqrt(keep.sum())).reshape(SIZE, SIZE)
    corner = ((d[:, 2] - d[:, 0]) * np.sqrt(keep.sum())).reshape(SIZE, SIZE)
    width = thin * (0.5 + 1.3 * noise(9))
    return np.clip(np.exp(-((wall / width) ** 1.2)) + 0.6 * np.exp(-((corner / (width * 1.8)) ** 2)), 0, 1)


wide, fine, patches = lace(700, 0.09, 0.20), lace(3800, 0.03, 0.26), noise(4, 5)
wide = np.clip(wide * (0.75 + 0.5 * noise(30, 3)), 0, 1)
picture = np.dstack([wide, fine, patches])
out = pathlib.Path(__file__).parents[2] / 'assets/island/foam.webp'
Image.fromarray((picture * 255).astype(np.uint8)).save(out, quality=72, method=6)
