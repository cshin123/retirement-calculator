"""Makes the sea's ripples: one tile of wind-blown waves that repeats without a seam.

    python waves.py <assets/gate/waves.jpg>
"""
import sys

import numpy as np
from PIL import Image

N, SIZE = 512, 64.0  # dots, and meters across
rng = np.random.default_rng(5)
k = np.fft.fftfreq(N, SIZE / N) * 2 * np.pi
kx, ky = np.meshgrid(k, k)
kk = np.hypot(kx, ky)
kk[0, 0] = 1
# The usual spectrum for a sea with a steady breeze, spread out so that no direction rules.
wind = 7.0
longest = wind**2 / 9.81
along = (kx * 0.8 + ky * 0.6) / kk
power = np.exp(-1 / (kk * longest) ** 2) / kk**4 * (0.25 + along**2) * np.exp(-((kk * 0.16) ** 2))
power[0, 0] = 0
waves = np.fft.ifft2((rng.normal(size=(N, N)) + 1j * rng.normal(size=(N, N))) * np.sqrt(power))
spectrum = np.fft.fft2(waves.real)
# Pinched crests: points are pulled toward the tops of the waves.
dx = np.fft.ifft2(-1j * kx / kk * spectrum).real
dy = np.fft.ifft2(-1j * ky / kk * spectrum).real
sx = np.fft.ifft2(1j * kx * spectrum).real
sy = np.fft.ifft2(1j * ky * spectrum).real
scale = 1 / np.sqrt((sx**2 + sy**2).mean() / 2)
pull = 0.55 * scale * 0.16
yy, xx = np.meshgrid(np.arange(N), np.arange(N), indexing='ij')


def at(a, y, x):
    y0, x0 = np.floor(y).astype(int), np.floor(x).astype(int)
    fy, fx = y - y0, x - x0
    g = lambda i, j: a[i % N, j % N]
    return (g(y0, x0) * (1 - fx) + g(y0, x0 + 1) * fx) * (1 - fy) + (g(y0 + 1, x0) * (1 - fx) + g(y0 + 1, x0 + 1) * fx) * fy


move = N / SIZE * pull
height = at(waves.real, yy + dy * move, xx + dx * move)
to_slope = lambda a, axis: (np.roll(a, -1, axis) - np.roll(a, 1, axis)) / 2
sx, sy = to_slope(height, 1), to_slope(height, 0)
one = np.sqrt((sx**2 + sy**2).mean() / 2)
rgb = np.stack([sx / one / 7 + 0.5, sy / one / 7 + 0.5, (height / height.std()) / 7 + 0.5], -1)
print('kept', ((rgb > 0) & (rgb < 1)).mean())
Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)).save(sys.argv[1], quality=92, subsampling=0)
