"""Trees for the island, modelled here and photographed from eight sides by Blender.

The page draws each tree as a flat picture that turns to the camera and picks the photo nearest to
the way it's seen. It takes light from the page's own sun, so there are two pictures: the color
(with the shade between the leaves) and which way each leaf faces.

    python trees.py OUT_FOLDER [tile size] [samples]
"""
import math
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image

OUT = sys.argv[1]
TILE = int(sys.argv[2]) if len(sys.argv) > 2 else 256
SAMPLES = int(sys.argv[3]) if len(sys.argv) > 3 else 24
VIEWS = 8
TILT = math.radians(16)  # the camera looks down a little, as the page's does
rng = np.random.default_rng(12)


class Shape:
    """Loose triangles, each corner with a color and the way the tree faces there."""

    def __init__(self):
        self.p, self.c, self.n = [], [], []

    def add(self, points, color, normals):
        points = np.asarray(points, float).reshape(-1, 3)
        self.p.append(points)
        self.c.append(np.broadcast_to(np.asarray(color, float), points.shape).copy())
        self.n.append(np.broadcast_to(np.asarray(normals, float), points.shape).copy())

    def quads(self, center, along, across, color, normals):
        """Leaf-shaped cards: a point at each end, wide in the middle."""
        a, b = center - along, center + along
        l, r = center - across - along * 0.1, center + across - along * 0.1
        points = np.stack([a, r, b, a, b, l], 1).reshape(-1, 3)
        self.add(points, np.repeat(color, 6, 0), np.repeat(normals, 6, 0))

    def limb(self, a, b, ra, rb, color=(0.16, 0.115, 0.085), sides=6):
        a, b = np.asarray(a, float), np.asarray(b, float)
        d = (b - a) / (np.linalg.norm(b - a) + 1e-9)
        u = np.cross(d, [0.3, 0.2, 1.0]); u /= np.linalg.norm(u)
        v = np.cross(d, u)
        t = np.linspace(0, 2 * np.pi, sides + 1)
        ring = np.cos(t)[:, None] * u + np.sin(t)[:, None] * v
        for i in range(sides):
            p, q = ring[i], ring[i + 1]
            self.add([a + p * ra, a + q * ra, b + q * rb, a + p * ra, b + q * rb, b + p * rb], color,
                     np.stack([p, q, q, p, q, p]))


def unit(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)


def fir(seed, tall=6.2, wide=1.45, thin=0.0):
    global rng
    rng = np.random.default_rng(seed)
    s = Shape()
    s.limb([0, 0, 0], [0, 0, tall * 0.97], 0.15, 0.015, sides=8)
    level, z = 0, 0.55
    while z < tall * 0.985:
        t = z / tall
        reach = wide * (1 - t) ** 0.85 * (0.75 + 0.25 * min(1, z / 1.2)) + 0.05
        count = 7 if t < 0.75 else 5
        start = rng.random() * 6.28
        for k in range(count):
            if rng.random() < thin:
                continue
            a = start + (k + rng.normal(0, 0.18)) / count * 6.28
            far = reach * rng.uniform(0.72, 1.12)
            out = np.array([math.cos(a), math.sin(a), 0])
            side = np.array([-math.sin(a), math.cos(a), 0])
            droop = 0.52 - 0.75 * t + rng.normal(0, 0.05)
            u = np.linspace(0.06, 1, max(5, int(far * 15)))
            # Boughs sag, then turn up at the tips.
            line = np.array([0, 0, z]) + out * (u * far)[:, None] + np.array([0, 0, 1]) * (
                -droop * far * u + 0.24 * far * u**2.4)[:, None]
            s.limb([0, 0, z], line[-1], 0.022, 0.004, sides=3)
            for j, at in enumerate(line):
                size = (0.36 * far * (1 - u[j]) ** 0.75 + 0.10) * rng.uniform(0.8, 1.2)
                for way in (-1, 1, 0):
                    n = 3 if way else 1
                    for m in range(n):
                        d = unit(out * (0.75 + 0.3 * m) + side * way + rng.normal(0, 0.16, 3) + [0, 0, -0.22 + 0.08 * m])
                        l = size * (1 - 0.25 * m) * (0.55 if way == 0 else 0.62)
                        c = at + d * l * 0.8 + [0, 0, -0.03 * m]
                        w = unit(np.cross(d, [0, 0, 1])) * l * 0.23
                        tip = 0.55 + 0.75 * u[j]
                        shade = np.array([0.050, 0.095, 0.045]) * tip * rng.uniform(0.75, 1.25)
                        # Fresh growth at the ends of the boughs.
                        shade = shade + np.array([0.040, 0.060, 0.008]) * max(0, u[j] - 0.72) * 2.6
                        face = unit(out * 0.85 + d * 0.35 + np.array([0, 0, 0.62]) + rng.normal(0, 0.16, 3))
                        s.quads(c[None], (d * l)[None], w[None], shade[None], face[None])
        z += (0.215 - 0.09 * t) * rng.uniform(0.85, 1.15)
        level += 1
    return s


def broad(seed, tall=4.6, wide=1.9, open_=0.5, low=0.95, leaves=27000, slim=1.0):
    global rng
    rng = np.random.default_rng(seed)
    s = Shape()
    tips = []

    def grow(a, d, length, r, depth):
        b = a + d * length
        s.limb(a, b, r, r * 0.68, sides=7 if depth < 2 else 4)
        if depth >= 4 or length < 0.22:
            tips.append(b)
            return
        if depth >= 2:
            tips.append(b)
        for k in range(3 if depth else 5):
            turn = rng.random() * 6.28
            u = unit(np.cross(d, [0.31, 0.72, 0.2])); v = np.cross(d, u)
            lean = rng.uniform(0.45, 0.95) * (1.1 if depth else 1.0) * slim
            e = unit(d * math.cos(lean) + (u * math.cos(turn) + v * math.sin(turn)) * math.sin(lean) + [0, 0, 0.16])
            grow(b, e, length * rng.uniform(0.62, 0.86), r * 0.6, depth + 1)

    grow(np.zeros(3), unit(np.array([0.06, 0.03, 1.0])), low, 0.19, 0)
    tips = np.array(tips)
    # Fit the crown to the size it should be.
    mid = np.array([0, 0, low])
    scale = np.array([wide / np.abs(tips[:, 0]).max(), wide / np.abs(tips[:, 1]).max(), (tall - low - 0.3) / (tips[:, 2] - low).max()])
    tips = mid + (tips - mid) * scale
    for part in s.p:
        lift = np.clip(part[:, 2:] / low, 0, 1)
        part[:] = part + ((mid + (part - mid) * scale) - part) * np.where(part[:, 2:] > low, 1, lift * 0)
    tips = tips[tips[:, 2] > low * 0.8]
    crown = np.array([0, 0, (low + tall) / 2])
    clumps = tips[rng.choice(len(tips), min(len(tips), 120), replace=False)]
    radius = rng.uniform(0.34, 0.60, len(clumps)) * wide / 1.9
    pick = rng.integers(0, len(clumps), leaves)
    out = unit(rng.normal(0, 1, (leaves, 3)) + [0, 0, 0.25])
    dist = rng.random(leaves) ** 0.30
    at = clumps[pick] + out * (radius[pick] * dist)[:, None] * [1.12, 1.12, 0.78]
    d = unit(rng.normal(0, 1, (leaves, 3)) + out * 0.7 - [0, 0, 0.35])
    w = unit(np.cross(d, unit(out + rng.normal(0, 0.55, (leaves, 3)))))
    size = rng.uniform(0.050, 0.098, leaves)[:, None]
    # A clump is lit as a clump, and the crown as a crown.
    face = unit(out * 0.95 + unit(at - crown) * 0.75 + rng.normal(0, 0.28, (leaves, 3)) + [0, 0, 0.18])
    glow = (0.42 + 0.30 * dist + 0.28 * rng.random(leaves))[:, None]
    tint = np.array([0.36, 0.40, 0.30]) * glow * (1 + rng.normal(0, 0.10, (leaves, 3)))
    s.quads(at, d * size, w * size * 0.52, tint, face)
    return s


KINDS = [
    # name, shape, half width, height (the box each photo covers)
    ('fir', fir(3), 1.75, 6.8),
    ('slim fir', fir(8, tall=6.3, wide=1.12, thin=0.12), 1.75, 6.8),
    ('oak', broad(5), 2.45, 5.0),
    ('birch', broad(14, tall=5.0, wide=1.35, low=1.3, leaves=20000, slim=0.75), 2.45, 5.0),
]


def to_mesh(s, name):
    p, c, n = (np.concatenate(v) for v in (s.p, s.c, s.n))
    mesh = bpy.data.meshes.new(name)
    count = len(p)
    mesh.vertices.add(count); mesh.loops.add(count); mesh.polygons.add(count // 3)
    mesh.vertices.foreach_set('co', p.ravel())
    mesh.loops.foreach_set('vertex_index', np.arange(count))
    mesh.polygons.foreach_set('loop_start', np.arange(0, count, 3))
    mesh.update()
    for label, v in (('Tint', c), ('Face', n)):
        a = mesh.attributes.new(label, 'FLOAT_VECTOR', 'POINT')
        a.data.foreach_set('vector', v.ravel())
    return bpy.data.objects.new(name, mesh)


def materials():
    made = []
    for label in ('Tint', 'Face'):
        m = bpy.data.materials.new(label)
        m.use_nodes = True
        t = m.node_tree; t.nodes.clear()
        out, glow, attr = (t.nodes.new(k) for k in ('ShaderNodeOutputMaterial', 'ShaderNodeEmission', 'ShaderNodeAttribute'))
        attr.attribute_name = label
        t.links.new(glow.outputs[0], out.inputs[0])
        if label == 'Tint':
            ao, power, mul = (t.nodes.new(k) for k in ('ShaderNodeAmbientOcclusion', 'ShaderNodeMath', 'ShaderNodeVectorMath'))
            ao.samples = 8; ao.inputs['Distance'].default_value = 1.1
            power.operation = 'MULTIPLY_ADD'; power.inputs[1].default_value = 1.15; power.inputs[2].default_value = 0.16
            mul.operation = 'SCALE'
            t.links.new(ao.outputs['AO'], power.inputs[0])
            t.links.new(attr.outputs['Vector'], mul.inputs[0])
            t.links.new(power.outputs[0], mul.inputs['Scale'])
            t.links.new(mul.outputs[0], glow.inputs[0])
        else:
            half = t.nodes.new('ShaderNodeVectorMath')
            half.operation = 'MULTIPLY_ADD'
            half.inputs[1].default_value = (0.5,) * 3; half.inputs[2].default_value = (0.5,) * 3
            t.links.new(attr.outputs['Vector'], half.inputs[0])
            t.links.new(half.outputs[0], glow.inputs[0])
        made.append(m)
    return made


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = False
    scene.cycles.filter_width = 1.2
    scene.render.film_transparent = True
    scene.view_settings.view_transform = 'Raw'
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_mode = 'RGBA'
    camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    camera.data.type = 'ORTHO'
    camera.data.clip_end = 100
    scene.collection.objects.link(camera)
    scene.camera = camera
    tint, face = materials()
    rows = {'tint': [], 'face': []}
    for name, shape, half, tall in KINDS:
        thing = to_mesh(shape, name)
        scene.collection.objects.link(thing)
        thing.data.materials.append(tint)
        scene.render.resolution_x = TILE
        scene.render.resolution_y = round(TILE * tall / (2 * half))
        camera.data.sensor_fit = 'HORIZONTAL'
        camera.data.ortho_scale = 2 * half
        got = {'tint': [], 'face': []}
        for i in range(VIEWS):
            a = i / VIEWS * 2 * math.pi
            back = Vector((math.sin(a) * math.cos(TILT), -math.cos(a) * math.cos(TILT), math.sin(TILT)))
            right = Vector((math.cos(a), math.sin(a), 0))
            up = back.cross(right)
            turn = Matrix((right, up, back)).transposed()
            # The foot of the tree is at the bottom edge, a little way up.
            middle = Vector((0, 0, 0)) + up * (tall / 2 - 0.25)
            camera.matrix_world = Matrix.Translation(middle + back * 40) @ turn.to_4x4()
            for kind, material in (('tint', tint), ('face', face)):
                thing.data.materials[0] = material
                scene.render.filepath = '/tmp/tree.exr'
                bpy.ops.render.render(write_still=True)
                image = bpy.data.images.load('/tmp/tree.exr', check_existing=False)
                w, h = image.size
                px = np.empty(w * h * 4, np.float32); image.pixels.foreach_get(px)
                bpy.data.images.remove(image)
                px = px.reshape(h, w, 4)[::-1]
                rgb = px[..., :3] / np.maximum(px[..., 3:], 1e-4)
                if kind == 'face':
                    n = rgb * 2 - 1
                    m = np.array(turn)
                    n = n @ m  # into right, up and toward the camera
                    n[..., 2] = np.maximum(n[..., 2], 0.05)
                    rgb = unit(n) * 0.5 + 0.5
                px = np.dstack([rgb, px[..., 3]])
                # Colors run on past the edges, so nothing pale shows around a leaf.
                got[kind].append(np.dstack([bleed(px), px[..., 3]]))
        for kind in rows:
            strip = np.hstack([np.asarray(squeeze(v)) for v in got[kind]])
            rows[kind].append(strip)
        thing.hide_render = True
    color, normal = np.vstack(rows['tint']), np.vstack(rows['face'])
    color[..., :3] = np.clip(color[..., :3], 0, 1) ** (1 / 2.2)
    save = lambda v, path, **k: Image.fromarray((np.clip(v, 0, 1) * 255 + 0.5).astype('uint8')).save(path, method=6, **k)
    save(color, f'{OUT}/trees.webp', quality=88, exact=True)
    save(normal[..., :3], f'{OUT}/trees-normal.webp', quality=88)


def bleed(px):
    from scipy.ndimage import gaussian_filter
    rgb, a = px[..., :3].copy(), px[..., 3]
    out, left = rgb * (a > 0.4)[..., None], (a > 0.4).astype(float)
    result, done = out.copy(), left > 0
    for blur in (1.5, 4, 12, 40):
        w = gaussian_filter(left, blur) + 1e-6
        soft = np.dstack([gaussian_filter(out[..., k], blur) / w for k in range(3)])
        take = ~done & (w > 1e-3)
        result[take] = soft[take]; done |= take
    return result


def squeeze(v):
    layers = [np.asarray(Image.fromarray(v[..., k].astype(np.float32)).resize((TILE, TILE), Image.LANCZOS)) for k in range(4)]
    return np.dstack(layers)


main()
