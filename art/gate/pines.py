"""Grows four pines in Blender and takes their picture in moonlight.

    python pines.py <assets/gate/pines.webp>
"""
import math
import sys

import bpy
import numpy as np
from PIL import Image

import light

rng = np.random.default_rng(21)
scene = light.clear()
material = bpy.data.materials.new('needles')
material.use_nodes = True
material.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.8, 0.8, 0.8, 1)
material.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.7


def pine(at, tall):
    verts, faces = [], []

    def blade(a, b, wide):
        a, b = np.array(a), np.array(b)
        side = np.cross(b - a, rng.normal(size=3))
        side *= wide / max(np.linalg.norm(side), 1e-6)
        n = len(verts)
        verts.extend([a - side, a + side, b])
        faces.append((n, n + 1, n + 2))

    lean = rng.normal(size=2) * 0.25
    trunk = lambda t: np.array([lean[0] * t**2 + 0.12 * math.sin(t * 5), lean[1] * t**2, t * tall])
    for i in range(30):
        for _ in range(3):
            blade(trunk(i / 30), trunk((i + 1.4) / 30), 0.14 * (1 - i / 30) + 0.02)
    levels = 23
    for i in range(levels):
        t = 0.14 + 0.84 * (i / levels) ** 0.92
        reach = tall * 0.25 * (1 - t) ** 0.85 * (0.6 + 0.7 * rng.random()) + 0.05
        for k in range(rng.integers(4, 8)):
            if rng.random() < 0.13:
                continue
            a = rng.random() * 2 * math.pi
            r = reach * rng.uniform(0.55, 1.12)
            root = trunk(t)
            droop = 0.34 - 0.5 * t + rng.normal() * 0.08
            tip = lambda s: root + np.array([math.cos(a) * r * s, math.sin(a) * r * s, -droop * r * s + 0.28 * r * s * s])
            blade(tip(0), tip(1), 0.03)
            for s in np.linspace(0.12, 1, 11):
                spread = 0.36 * r * (1 - s * 0.75) + 0.05
                for way in (-1, 1):
                    b = a + way * rng.uniform(0.6, 1.1)
                    end = tip(s) + np.array([math.cos(b), math.sin(b), -0.22 + rng.normal() * 0.12]) * spread
                    start = tip(s)
                    for q in np.linspace(0.1, 1, 5):
                        mid = start + (end - start) * q
                        for _ in range(3):
                            d = rng.normal(size=3) * 0.075 * min(1, reach + 0.25) + (end - start) * 0.22 + np.array([0, 0, -0.05])
                            blade(mid, mid + d, 0.016)
    mesh = bpy.data.meshes.new('pine')
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    mesh.materials.append(material)
    thing = bpy.data.objects.new('pine', mesh)
    thing.location = at
    scene.collection.objects.link(thing)


for i, tall in enumerate((9.7, 9.2, 9.8, 8.8)):
    pine((i * 5 + 2.5, 0, 0.1), tall)
light.set_sky(0.35)
light.add_light('SUN', 'moon', 4, toward=(0.80, -0.62, -0.10), angle=0.03)
camera = bpy.data.cameras.new('camera')
camera.type = 'ORTHO'
camera.sensor_fit = 'VERTICAL'
camera.ortho_scale = 10
eye = bpy.data.objects.new('camera', camera)
eye.location, eye.rotation_euler = (10, -40, 5), (math.pi / 2, 0, 0)
scene.collection.objects.link(eye)
scene.camera = eye
scene.cycles.samples = 48
scene.cycles.use_denoising = False
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = 1024, 512
scene.render.filepath = '/tmp/pines.png'
scene.render.image_settings.color_mode = 'RGBA'
bpy.ops.render.render(write_still=True)
a = np.asarray(Image.open('/tmp/pines.png')).astype(np.float32)
# Clear dots take their neighbors' color, so no pale edge shows from far away.
rgb, alpha = a[..., :3], a[..., 3:]
soft, weight = rgb * (alpha > 20), (alpha > 20).astype(np.float32)
for _ in range(12):
    for axis in (0, 1):
        for step in (-1, 1):
            soft, weight = soft + np.roll(soft, step, axis) * 0.5, weight + np.roll(weight, step, axis) * 0.5
fill = soft / np.maximum(weight, 1e-6)
rgb = np.where(alpha > 20, rgb, fill)
Image.fromarray(np.concatenate([rgb, np.maximum(alpha, 3)], -1).clip(0, 255).astype(np.uint8)).save(sys.argv[1], quality=85, alpha_quality=80, method=6)
