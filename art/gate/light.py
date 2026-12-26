"""Lights the gate in Blender. Run with the `bpy` module from PyPI.

    python light.py look  <picture.png> [detail]   a quick picture from the page's camera
    python light.py bake  <folder>                 the pictures and shapes that the page uses
"""
import math
import pickle
import sys
from pathlib import Path

import bpy
import numpy as np

import shapes

LANTERN = (11.7, 12.6, 6.3)
DOOR_OPEN = 1.5  # radians


def to_blender(p):
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.max_bounces = 3
    scene.cycles.diffuse_bounces = 3
    scene.cycles.use_adaptive_sampling = False
    scene.view_settings.view_transform = 'Standard'
    world = scene.world = bpy.data.worlds.new('sky')
    world.use_nodes = True
    return scene


def stone_material():
    m = bpy.data.materials.new('painted')
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    nodes.clear()
    color = nodes.new('ShaderNodeAttribute')
    color.attribute_name = 'color'
    matte = nodes.new('ShaderNodeBsdfDiffuse')
    out = nodes.new('ShaderNodeOutputMaterial')
    links.new(color.outputs['Color'], matte.inputs['Color'])
    links.new(matte.outputs['BSDF'], out.inputs['Surface'])
    target = nodes.new('ShaderNodeTexImage')
    target.name = 'target'
    nodes.active = target
    return m


def mesh_from(part, material, box=None):
    h, w = part.shape
    index = np.arange(h * w).reshape(h, w)
    quads = np.stack([index[:-1, :-1], index[:-1, 1:], index[1:, 1:], index[1:, :-1]], -1).reshape(-1, 4)
    mesh = bpy.data.meshes.new(part.name)
    mesh.vertices.add(h * w)
    mesh.vertices.foreach_set('co', to_blender(part.points).astype(np.float32).ravel())
    mesh.loops.add(quads.size)
    mesh.loops.foreach_set('vertex_index', quads.astype(np.int32).ravel())
    mesh.polygons.add(len(quads))
    mesh.polygons.foreach_set('loop_start', np.arange(0, quads.size, 4, dtype=np.int32))
    mesh.polygons.foreach_set('use_smooth', np.ones(len(quads), bool))
    color = mesh.attributes.new('color', 'FLOAT_COLOR', 'POINT')
    rgba = np.concatenate([part.color, np.ones((h, w, 1), np.float32)], -1)
    color.data.foreach_set('color', rgba.astype(np.float32).ravel())
    if box is not None:
        x, y, size = box
        u, v = np.meshgrid((x + 0.5 + np.arange(w)) / size[0], (y + 0.5 + np.arange(h)) / size[1])
        uv = np.stack([u, v], -1).reshape(-1, 2)[quads.ravel()].astype(np.float32)
        layer = mesh.uv_layers.new(name='uv')
        layer.data.foreach_set('uv', uv.ravel())
    mesh.materials.append(material)
    mesh.update()
    thing = bpy.data.objects.new(part.name, mesh)
    bpy.context.scene.collection.objects.link(thing)
    if part.group.startswith('door'):
        side = int(part.group[4:])
        thing.location = (side * shapes.OPEN, -0.4, 0)
    return thing


def turn_doors(things, amount):
    for thing in things:
        for side in (-1, 1):
            if thing.name in (f'door{side}', f'edge{side}'):
                thing.rotation_euler = (0, 0, side * -amount)


def add_light(kind, name, energy, at=(0, 0, 0), toward=None, **extra):
    data = bpy.data.lights.new(name, kind)
    data.energy = energy
    for key, value in extra.items():
        setattr(data, key, value)
    thing = bpy.data.objects.new(name, data)
    thing.location = tuple(to_blender(np.array(at, float)))
    if toward is not None:
        from mathutils import Vector

        thing.rotation_euler = Vector(to_blender(np.array(toward, float))).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(thing)
    return thing


def set_sky(strength):
    """Soft light from all of the sky, a little more from high up, and a trace off the sea."""
    tree = bpy.context.scene.world.node_tree
    tree.nodes.clear()
    where = tree.nodes.new('ShaderNodeTexCoord')
    split = tree.nodes.new('ShaderNodeSeparateXYZ')
    ramp = tree.nodes.new('ShaderNodeMapRange')
    for name, value in (('From Min', -0.15), ('From Max', 0.8), ('To Min', 0.12), ('To Max', 1.0)):
        ramp.inputs[name].default_value = value
    back = tree.nodes.new('ShaderNodeBackground')
    power = tree.nodes.new('ShaderNodeMath')
    power.operation = 'MULTIPLY'
    power.inputs[1].default_value = strength
    out = tree.nodes.new('ShaderNodeOutputWorld')
    tree.links.new(where.outputs['Generated'], split.inputs[0])
    tree.links.new(split.outputs['Z'], ramp.inputs['Value'])
    tree.links.new(ramp.outputs[0], power.inputs[0])
    tree.links.new(power.outputs[0], back.inputs['Strength'])
    tree.links.new(back.outputs[0], out.inputs[0])


def remove_lights():
    for thing in [t for t in bpy.data.objects if t.type == 'LIGHT']:
        bpy.data.objects.remove(thing)


# Three sets of lights, each kept in one channel of a picture so the page can dim them one by one.
def light_moon(color=(1, 1, 1), power=1.0):
    set_sky(0.33 * power)
    add_light('SUN', 'moon', 3.3 * power, toward=(0.80, -0.52, -0.30), angle=0.03, color=color)


def light_lanterns(color=(1, 1, 1), power=1.0):
    set_sky(0)
    for side in (-1, 1):
        x, y, z = LANTERN
        add_light('POINT', f'lantern{side}', 5200 * power, at=(side * x, y, z), shadow_soft_size=0.35, color=color)


def light_dawn(color=(1, 1, 1), power=1.0):
    set_sky(0)
    add_light('AREA', 'dawn', 30000 * power, at=(0, 11, -13.5), toward=(0, -0.02, 1), shape='RECTANGLE', size=19, size_y=25, color=color)


def denoise(pixels):
    """Blender's own denoiser, run on a picture."""
    h, w = pixels.shape[:2]
    scene = bpy.context.scene
    image = bpy.data.images.new('noisy', w, h, float_buffer=True, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = pixels
    image.pixels.foreach_set(rgba.ravel())
    tree = bpy.data.node_groups.new('clean', 'CompositorNodeTree')
    source = tree.nodes.new('CompositorNodeImage')
    source.image = image
    clean = tree.nodes.new('CompositorNodeDenoise')
    clean.inputs['HDR'].default_value = True
    tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    out = tree.nodes.new('NodeGroupOutput')
    tree.links.new(source.outputs['Image'], clean.inputs['Image'])
    tree.links.new(clean.outputs['Image'], out.inputs[0])
    before = scene.compositing_node_group, scene.camera
    scene.compositing_node_group = tree
    scene.render.use_compositing = True
    scene.render.compositor_device = 'CPU'
    scene.render.resolution_x, scene.render.resolution_y = w, h
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'
    empty = bpy.data.scenes.new('empty')
    scene.render.filepath = '/tmp/clean.exr'
    hidden = [t for t in scene.objects if not t.hide_render]
    for thing in hidden:
        thing.hide_render = True
    if not scene.camera:
        eye = bpy.data.objects.new('eye', bpy.data.cameras.new('eye'))
        scene.collection.objects.link(eye)
        scene.camera = eye
    samples, scene.cycles.samples = scene.cycles.samples, 1
    bpy.ops.render.render(write_still=True)
    scene.cycles.samples = samples
    for thing in hidden:
        thing.hide_render = False
    scene.compositing_node_group, _ = before
    bpy.data.scenes.remove(empty)
    result = bpy.data.images.load('/tmp/clean.exr', check_existing=False)
    result.colorspace_settings.name = 'Non-Color'
    got = np.empty(w * h * 4, np.float32)
    result.pixels.foreach_get(got)
    bpy.data.images.remove(result)
    bpy.data.images.remove(image)
    return got.reshape(h, w, 4)[..., :3]


def pack(parts, size, gap=8):
    """Puts each part in the lowest gap that fits it. Gives where each part goes in its picture."""
    floor, boxes = np.zeros(size[0], int), {}
    for part in sorted(parts, key=lambda p: (-p.shape[0], -p.shape[1])):
        h, w = part.shape[0] + gap, part.shape[1] + gap
        tops = np.lib.stride_tricks.sliding_window_view(floor, w).max(1)
        x = int(np.argmin(tops))
        y = int(tops[x])
        if y + h > size[1]:
            raise SystemExit(f'No room for {part.name}: {y + h} of {size[1]}')
        floor[x : x + w] = y + h
        boxes[part.name] = (x + gap // 2, y + gap // 2, size)
    return boxes


def spread(picture, boxes, parts, values, gap=4):
    for part in parts:
        x, y, _ = boxes[part.name]
        h, w = part.shape
        edge = np.pad(values(part), ((gap, gap), (gap, gap), (0, 0)), mode='edge')
        picture[y - gap : y + h + gap, x - gap : x + w + gap] = edge
    return picture


def bake_light(things, size, samples):
    scene = bpy.context.scene
    image = bpy.data.images.new('light', *size, float_buffer=True, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    target = bpy.data.materials['painted'].node_tree.nodes['target']
    target.image = image
    bpy.data.materials['painted'].node_tree.nodes.active = target
    scene.cycles.samples = samples
    scene.render.bake.use_clear = True
    scene.render.bake.margin = 4
    bpy.ops.object.select_all(action='DESELECT')
    for thing in things:
        thing.select_set(True)
    bpy.context.view_layer.objects.active = things[0]
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})
    got = np.empty(size[0] * size[1] * 4, np.float32)
    image.pixels.foreach_get(got)
    bpy.data.images.remove(image)
    return got.reshape(size[1], size[0], 4)[..., :3]


SIZES = {'gate': (2048, 2048), 'cliff': (2048, 2048)}


def bake(folder, detail, samples):
    import time

    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    start = time.time()
    parts = shapes.everything(detail)
    print('shapes', time.time() - start, flush=True)
    clear()
    material = stone_material()
    result = {'parts': [], 'light': {}}
    things = {}
    for atlas, full in SIZES.items():
        size = tuple(round(n * detail) for n in full)
        here = [p for p in parts if p.atlas == atlas]
        boxes = pack(here, size, gap=max(2, round(8 * detail)))
        for part in here:
            things[part.name] = mesh_from(part, material, boxes[part.name])
            result['parts'].append((part, boxes[part.name]))
    names = {atlas: [p.name for p in parts if p.atlas == atlas] for atlas in SIZES}
    stacks = [n for n in things if n.startswith('stack')]
    for i, name in enumerate(stacks):
        things[name].location = (600 + 200 * i, -900, 0)
    for channel, lights in enumerate((light_moon, light_lanterns, light_dawn)):
        remove_lights()
        lights()
        turn_doors(things.values(), DOOR_OPEN if lights is light_dawn else 0)
        if lights is light_dawn:
            # The pillars are past the gate, with the sunrise beyond them.
            add_light('AREA', 'sunrise', 2.5e6, at=(700 + 260, 90, 900 - 620), toward=(-0.38, -0.12, 0.9), size=160)
        for atlas, full in SIZES.items():
            size = tuple(round(n * detail) for n in full)
            light = bake_light([things[n] for n in names[atlas]], size, samples)
            np.save(folder / f'raw-{atlas}-{channel}.npy', light[..., 1].astype(np.float32))
            clean = denoise(light)
            result['light'][atlas, channel] = clean[..., 1].copy()
            print(atlas, channel, round(time.time() - start), clean.mean(), clean.max(), flush=True)
    with open(folder / 'baked.pickle', 'wb') as file:
        pickle.dump(result, file, protocol=4)


def look(path, detail):
    scene = clear()
    parts = shapes.everything(detail)
    material = stone_material()
    things = [mesh_from(p, material) for p in parts if not p.name.startswith('stack')]
    is_open = 'open' in sys.argv
    turn_doors(things, DOOR_OPEN if is_open else 0)
    light_moon((0.50, 0.68, 1.0), 0.5)
    sky = bpy.context.scene.world.node_tree
    sky.nodes['Background'].inputs['Color'].default_value = (0.35, 0.55, 1.0, 1)
    for side in (-1, 1):
        x, y, z = LANTERN
        add_light('POINT', f'lantern{side}', 4200, at=(side * x, y, z), shadow_soft_size=0.35, color=(1, 0.52, 0.18))
    if is_open:
        add_light('AREA', 'dawn', 30000, at=(0, 11, -13.5), toward=(0, -0.02, 1), shape='RECTANGLE', size=19, size_y=25, color=(1, 0.62, 0.28))
    wide = 'wide' in sys.argv
    near = 'near' in sys.argv
    camera = bpy.data.cameras.new('camera')
    camera.sensor_fit = 'VERTICAL'
    camera.angle = math.radians(38)
    camera.clip_end = 2000
    eye = bpy.data.objects.new('camera', camera)
    at, to = ((-4, 7, 38), (3, 12, 0)) if near else ((0, 6, 155 if wide else 172), (0, 24, 0))
    from mathutils import Vector

    a, b = Vector(to_blender(np.array(at, float))), Vector(to_blender(np.array(to, float)))
    eye.location, eye.rotation_euler = a, (b - a).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(eye)
    scene.camera = eye
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = (1280, 720) if wide else (900, 1000) if near else (560, 1200)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    if sys.argv[1] == 'look':
        look(sys.argv[2], float(sys.argv[3]))
    else:
        bake(sys.argv[2], float(sys.argv[3]), int(sys.argv[4]))
