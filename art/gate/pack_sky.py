"""Packs the dots from sky.cjs into a picture: python pack_sky.py <night.raw> <night.webp>"""
import sys

import numpy as np
from PIL import Image

dots = np.fromfile(sys.argv[1], 'u1')
width = round((len(dots) / 4 / 0.375) ** 0.5)
dots = dots.reshape(-1, width, 4).copy()
# How clear the sky is goes in the alpha, for the stars. At 0, browsers would drop the color.
dots[..., 3] = dots[..., 3].clip(40, 255)
Image.fromarray(dots).save(sys.argv[2], quality=97, alpha_quality=60, method=6)
