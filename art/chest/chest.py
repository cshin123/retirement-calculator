"""The treasure chest: its shape, materials, lights and how it moves. Run by film.py."""

import math
import random

import bpy
from mathutils import Euler, Matrix, Vector

# Sizes in meters-ish: x across, y deep (the front is -y), z up.
WIDTH, DEPTH, BASE = 2.3, 1.45, 1.02
LID = 0.72
WALL = 0.09
HINGE = Vector((0, DEPTH / 2, BASE))


# ---------- materials ----------
def new_material(name):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    return material, nodes, links, nodes["Principled BSDF"]


def ramp(nodes, *stops):
    node = nodes.new("ShaderNodeValToRGB")
    elements = node.color_ramp.elements
    while len(elements) < len(stops):
        elements.new(0.5)
    for element, (at, color) in zip(elements, stops):
        element.position, element.color = at, (*color, 1)
    return node


def math_node(nodes, links, operation, a, b):
    node = nodes.new("ShaderNodeMath")
    node.operation = operation
    for i, value in enumerate((a, b)):
        if isinstance(value, (int, float)):
            node.inputs[i].default_value = value
        else:
            links.new(value, node.inputs[i])
    return node.outputs[0]


def noise(nodes, links, vector, scale, detail=6, rough=0.6, distortion=0):
    node = nodes.new("ShaderNodeTexNoise")
    node.inputs["Scale"].default_value = scale
    node.inputs["Detail"].default_value = detail
    node.inputs["Roughness"].default_value = rough
    node.inputs["Distortion"].default_value = distortion
    links.new(vector, node.inputs["Vector"])
    return node.outputs[0]


def edge_wear(nodes, links, radius):
    """1 on edges, 0 on flat parts: how far a rounded normal is from the real one."""
    bevel = nodes.new("ShaderNodeBevel")
    bevel.samples = 6
    bevel.inputs["Radius"].default_value = radius
    geometry = nodes.new("ShaderNodeNewGeometry")
    dot = nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    links.new(bevel.outputs[0], dot.inputs[0])
    links.new(geometry.outputs["Normal"], dot.inputs[1])
    return math_node(nodes, links, "SUBTRACT", 1, dot.outputs["Value"])


def wood():
    """Walnut boards. Each board's grain runs along its x and starts somewhere else."""
    material, nodes, links, shader = new_material("wood")
    coordinates = nodes.new("ShaderNodeTexCoord")
    info = nodes.new("ShaderNodeObjectInfo")
    shift = nodes.new("ShaderNodeVectorMath")
    shift.operation = "MULTIPLY_ADD"
    links.new(coordinates.outputs["Object"], shift.inputs[0])
    shift.inputs[1].default_value = (0.55, 6.5, 6.5)
    spread = nodes.new("ShaderNodeCombineXYZ")
    for i, times in enumerate((37, 91, 53)):
        links.new(math_node(nodes, links, "MULTIPLY", info.outputs["Random"], times), spread.inputs[i])
    links.new(spread.outputs[0], shift.inputs[2])
    at = shift.outputs[0]
    grain = noise(nodes, links, at, 2.2, 10, 0.62, 1.4)
    fine = nodes.new("ShaderNodeVectorMath")
    fine.operation = "MULTIPLY"
    fine.inputs[1].default_value = (3, 9, 9)
    links.new(at, fine.inputs[0])
    fibers = noise(nodes, links, fine.outputs[0], 3, 6, 0.7)
    color = ramp(
        nodes,
        (0.25, (0.028, 0.010, 0.005)),
        (0.45, (0.115, 0.040, 0.015)),
        (0.6, (0.235, 0.090, 0.032)),
        (0.78, (0.37, 0.165, 0.062)),
    )
    mixed = math_node(nodes, links, "ADD", math_node(nodes, links, "MULTIPLY", grain, 0.72),
                      math_node(nodes, links, "MULTIPLY", fibers, 0.28))
    links.new(mixed, color.inputs[0])
    tint = nodes.new("ShaderNodeHueSaturation")
    links.new(color.outputs[0], tint.inputs["Color"])
    links.new(math_node(nodes, links, "ADD", 0.72, math_node(nodes, links, "MULTIPLY", info.outputs["Random"], 0.6)),
              tint.inputs["Value"])
    worn = nodes.new("ShaderNodeMix")
    worn.data_type = "RGBA"
    links.new(math_node(nodes, links, "MULTIPLY", edge_wear(nodes, links, 0.02), 3.2), worn.inputs["Factor"])
    links.new(tint.outputs[0], worn.inputs[6])
    worn.inputs[7].default_value = (0.42, 0.21, 0.09, 1)
    links.new(worn.outputs[2], shader.inputs["Base Color"])
    rough = nodes.new("ShaderNodeMapRange")
    links.new(fibers, rough.inputs[0])
    rough.inputs[3].default_value, rough.inputs[4].default_value = 0.34, 0.62
    links.new(rough.outputs[0], shader.inputs["Roughness"])
    shader.inputs["Coat Weight"].default_value = 0.35
    shader.inputs["Coat Roughness"].default_value = 0.22
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.55
    bump.inputs["Distance"].default_value = 0.02
    links.new(mixed, bump.inputs["Height"])
    links.new(bump.outputs[0], shader.inputs["Normal"])
    return material


def gold(name="gold", color=(1.0, 0.56, 0.13), dirt=0.6, rough=(0.12, 0.34), dents=0.3, scale=5):
    """Old gold: bright where it's rubbed, dark in the corners, beaten all over."""
    material, nodes, links, shader = new_material(name)
    at = nodes.new("ShaderNodeTexCoord").outputs["Object"]
    patches = noise(nodes, links, at, scale, 8, 0.65)
    occlusion = nodes.new("ShaderNodeAmbientOcclusion")
    occlusion.samples = 8
    occlusion.inputs["Distance"].default_value = 0.09
    grime = nodes.new("ShaderNodeMapRange")
    links.new(math_node(nodes, links, "MULTIPLY", occlusion.outputs["AO"],
                        math_node(nodes, links, "ADD", 0.55, patches)), grime.inputs[0])
    grime.inputs[1].default_value, grime.inputs[2].default_value = 0.35, 0.8
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    links.new(grime.outputs[0], mix.inputs["Factor"])
    mix.inputs[6].default_value = (*[c * (1 - dirt) * k for c, k in zip(color, (0.9, 0.7, 0.5))], 1)
    mix.inputs[7].default_value = (*color, 1)
    links.new(mix.outputs[2], shader.inputs["Base Color"])
    shader.inputs["Metallic"].default_value = 1
    roughness = nodes.new("ShaderNodeMapRange")
    links.new(patches, roughness.inputs[0])
    roughness.inputs[1].default_value, roughness.inputs[2].default_value = 0.35, 0.7
    roughness.inputs[3].default_value, roughness.inputs[4].default_value = rough
    links.new(roughness.outputs[0], shader.inputs["Roughness"])
    beaten = nodes.new("ShaderNodeTexVoronoi")
    beaten.feature = "SMOOTH_F1"
    beaten.inputs["Scale"].default_value = 15
    links.new(at, beaten.inputs["Vector"])
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = dents
    bump.inputs["Distance"].default_value = 0.012
    links.new(beaten.outputs["Distance"], bump.inputs["Height"])
    scratches = nodes.new("ShaderNodeBump")
    scratches.inputs["Strength"].default_value = 0.12
    scratches.inputs["Distance"].default_value = 0.004
    links.new(noise(nodes, links, at, 60, 4, 0.7), scratches.inputs["Height"])
    links.new(bump.outputs[0], scratches.inputs["Normal"])
    links.new(scratches.outputs[0], shader.inputs["Normal"])
    return material


def velvet():
    material, _, _, shader = new_material("velvet")
    shader.inputs["Base Color"].default_value = (0.16, 0.012, 0.018, 1)
    shader.inputs["Roughness"].default_value = 0.9
    shader.inputs["Sheen Weight"].default_value = 1
    shader.inputs["Sheen Tint"].default_value = (1, 0.35, 0.25, 1)
    return material


def gem(name, color):
    material, _, _, shader = new_material(name)
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Transmission Weight"].default_value = 0.85
    shader.inputs["Roughness"].default_value = 0.02
    shader.inputs["IOR"].default_value = 1.75
    shader.inputs["Emission Color"].default_value = (*color, 1)
    shader.inputs["Emission Strength"].default_value = 0.35
    return material


def portal():
    """A whirlpool of light. `turn` winds it round and `strength` lights it."""
    material = bpy.data.materials.new("portal")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    split = nodes.new("ShaderNodeSeparateXYZ")
    links.new(nodes.new("ShaderNodeTexCoord").outputs["Object"], split.inputs[0])
    x, y = split.outputs[0], split.outputs[1]
    calc = lambda op, a, b: math_node(nodes, links, op, a, b)
    radius = calc("SQRT", calc("ADD", calc("MULTIPLY", x, x), calc("MULTIPLY", y, y)), 0)
    turn = nodes.new("ShaderNodeValue")
    turn.name = "turn"
    depth = calc("LOGARITHM", calc("ADD", radius, 0.03), math.e)
    angle = calc("ADD", calc("ARCTAN2", y, x), calc("ADD", calc("MULTIPLY", depth, 1.9), turn.outputs[0]))
    place = nodes.new("ShaderNodeCombineXYZ")
    links.new(calc("MULTIPLY", calc("COSINE", angle, 0), 1.5), place.inputs[0])
    links.new(calc("MULTIPLY", calc("SINE", angle, 0), 1.5), place.inputs[1])
    links.new(calc("ADD", calc("MULTIPLY", depth, 0.55), calc("MULTIPLY", turn.outputs[0], 0.16)), place.inputs[2])
    broad = noise(nodes, links, place.outputs[0], 1.5, 7, 0.58, 0.7)
    stretch = nodes.new("ShaderNodeVectorMath")
    stretch.operation = "MULTIPLY"
    stretch.inputs[1].default_value = (4.5, 4.5, 1.1)
    links.new(place.outputs[0], stretch.inputs[0])
    threads = noise(nodes, links, stretch.outputs[0], 1.6, 6, 0.62, 0.3)
    core = calc("POWER", 2.718, calc("MULTIPLY", radius, -8))
    light = calc("ADD", calc("ADD", calc("MULTIPLY", broad, 0.75), calc("MULTIPLY", threads, 0.5)), calc("MULTIPLY", core, 0.75))
    color = ramp(nodes, (0.46, (0.10, 0.009, 0.002)), (0.60, (0.55, 0.075, 0.008)), (0.74, (1.25, 0.36, 0.045)),
                 (0.92, (2.6, 1.25, 0.32)), (1.0, (6, 4.2, 1.9)))
    links.new(light, color.inputs[0])
    emission = nodes.new("ShaderNodeEmission")
    emission.name = "light"
    emission.inputs["Strength"].default_value = 0
    links.new(color.outputs[0], emission.inputs["Color"])
    clear = nodes.new("ShaderNodeBsdfTransparent")
    mix = nodes.new("ShaderNodeMixShader")
    mix.name = "cover"
    mix.inputs[0].default_value = 0
    links.new(clear.outputs[0], mix.inputs[1])
    links.new(emission.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], nodes.new("ShaderNodeOutputMaterial").inputs[0])
    return material


def mark_front(material):
    """Writes 1 where a thing is part of the chest's front, so the page can go behind it."""
    nodes, links = material.node_tree.nodes, material.node_tree.links
    output = nodes.new("ShaderNodeOutputAOV")
    output.aov_name = "front"
    links.new(nodes.new("ShaderNodeObjectInfo").outputs["Object Index"], output.inputs["Value"])


def glow():
    """The light inside. Its strength is animated."""
    material = bpy.data.materials.new("glow")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    emission = nodes.new("ShaderNodeEmission")
    emission.name = "light"
    emission.inputs["Color"].default_value = (1, 0.60, 0.20, 1)
    emission.inputs["Strength"].default_value = 0
    links.new(emission.outputs[0], nodes.new("ShaderNodeOutputMaterial").inputs[0])
    return material


# ---------- shapes ----------
def finish(thing, material, parent=None, bevel=0.0, smooth=True, segments=3):
    thing.data.materials.append(material)
    if bevel:
        modifier = thing.modifiers.new("bevel", "BEVEL")
        modifier.width, modifier.segments, modifier.limit_method = bevel, segments, "ANGLE"
        modifier.harden_normals = False
    if smooth:
        for face in thing.data.polygons:
            face.use_smooth = True
        thing.data.set_sharp_from_angle(angle=math.radians(38))
    if parent:
        thing.parent = parent
    return thing


def box(name, size, at, material, parent=None, bevel=0.012, turn=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=turn)
    thing = bpy.context.object
    thing.name = name
    thing.data.transform(Matrix.Diagonal((*size, 1)))
    return finish(thing, material, parent, bevel)


def mesh(name, points, faces, material, parent=None, bevel=0.0, at=(0, 0, 0)):
    data = bpy.data.meshes.new(name)
    data.from_pydata(points, [], faces)
    data.update()
    thing = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(thing)
    thing.location = at
    return finish(thing, material, parent, bevel)


def lid_curve(angle, out=0.0):
    """The lid's outline seen from the side, from the front (0) over the top to the back (pi)."""
    return Vector((0, -(DEPTH / 2 + out) * math.cos(angle), (LID + out) * math.sin(angle) ** 0.86))


def lid_band(name, x0, x1, inner, outer, material, parent, bevel=0.01, from_angle=0.0, to_angle=math.pi, steps=48):
    """A strip that follows the lid's curve."""
    points, faces = [], []
    for i in range(steps + 1):
        angle = from_angle + (to_angle - from_angle) * i / steps
        for x, out in ((x0, inner), (x1, inner), (x1, outer), (x0, outer)):
            p = lid_curve(angle, out)
            points.append((x, p.y, p.z))
    for i in range(steps):
        a, b = i * 4, i * 4 + 4
        for k in range(4):
            faces.append((a + k, a + (k + 1) % 4, b + (k + 1) % 4, b + k))
    faces += [(3, 2, 1, 0), tuple(steps * 4 + k for k in range(4))]
    return mesh(name, points, faces, material, parent, bevel, at=(0, 0, BASE))


def rivets(places, material, parent, size=0.034):
    for at, normal in places:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=size, location=at)
        stud = bpy.context.object
        stud.name = "rivet"
        stud.data.transform(Matrix.Diagonal((1, 1, 0.6, 1)))
        stud.rotation_mode = "QUATERNION"
        stud.rotation_quaternion = Vector(normal).to_track_quat("Z", "Y")
        finish(stud, material, parent)


def ring(name, at, major, minor, turn, material, parent, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_torus_add(
        location=at, rotation=turn, major_radius=major, minor_radius=minor, major_segments=56, minor_segments=18
    )
    thing = bpy.context.object
    thing.name = name
    thing.scale = scale
    return finish(thing, material, parent)


def build_body(root, m):
    wood_, gold_ = m["wood"], m["gold"]
    boards = 4
    height = BASE / boards
    for side, y in (("front", -DEPTH / 2 + WALL / 2), ("back", DEPTH / 2 - WALL / 2)):
        for i in range(boards):
            box(f"{side} board", (WIDTH - 0.02, WALL, height - 0.012), (0, y, height * (i + 0.5)), wood_, root, 0.014)
    for x in (-WIDTH / 2 + WALL / 2, WIDTH / 2 - WALL / 2):
        for i in range(boards):
            board = box("side board", (DEPTH - 0.02, WALL, height - 0.012), (x, 0, height * (i + 0.5)), wood_, root, 0.014)
            board.rotation_euler = (0, 0, math.pi / 2)
    box("floor", (WIDTH - 0.1, DEPTH - 0.1, 0.06), (0, 0, 0.05), wood_, root)
    for y in (-DEPTH / 2 + WALL + 0.008, DEPTH / 2 - WALL - 0.008):
        box("lining", (WIDTH - 2 * WALL, 0.014, BASE - 0.12), (0, y, BASE / 2), m["velvet"], root, 0)
    for x in (-WIDTH / 2 + WALL + 0.008, WIDTH / 2 - WALL - 0.008):
        box("lining", (0.014, DEPTH - 2 * WALL, BASE - 0.12), (x, 0, BASE / 2), m["velvet"], root, 0)

    # A gold rim, a gold foot, straps and corners.
    t = 0.035
    for z, h in ((BASE - 0.065, 0.13), (0.075, 0.15)):
        for y in (-DEPTH / 2 - t / 2 + 0.004, DEPTH / 2 + t / 2 - 0.004):
            box("rim", (WIDTH + 2 * t, t, h), (0, y, z), gold_, root)
        for x in (-WIDTH / 2 - t / 2 + 0.004, WIDTH / 2 + t / 2 - 0.004):
            box("rim", (t, DEPTH, h), (x, 0, z), gold_, root)
    for y in (-DEPTH / 2 + WALL / 2, DEPTH / 2 - WALL / 2):
        box("lip", (WIDTH, WALL + 0.02, 0.02), (0, y, BASE - 0.002), gold_, root, 0.006)
    for x in (-WIDTH / 2 + WALL / 2, WIDTH / 2 - WALL / 2):
        box("lip", (WALL + 0.02, DEPTH, 0.02), (x, 0, BASE - 0.002), gold_, root, 0.006)
    studs = []
    for x in STRAPS:
        box("strap", (0.2, 0.05, BASE), (x, -DEPTH / 2 - 0.018, BASE / 2), gold_, root)
        for z in (0.24, 0.42, 0.6, 0.78):
            studs.append(((x, -DEPTH / 2 - 0.045, z), (0, -1, 0)))
    for sx in (-1, 1):
        for sy in (-1, 1):
            box("corner", (0.15, 0.052, BASE), (sx * (WIDTH / 2 - 0.045), sy * (DEPTH / 2 + 0.014), BASE / 2), gold_, root)
            box("corner", (0.052, 0.15, BASE), (sx * (WIDTH / 2 + 0.014), sy * (DEPTH / 2 - 0.045), BASE / 2), gold_, root)
        for z in (0.24, 0.42, 0.6, 0.78):
            studs.append(((sx * (WIDTH / 2 - 0.05), -DEPTH / 2 - 0.043, z), (0, -1, 0)))
        for sy in (-1, 1):
            for z in (0.24, 0.6):
                studs.append(((sx * (WIDTH / 2 + 0.043), sy * (DEPTH / 2 - 0.05), z), (sx, 0, 0)))
        # Feet and handles.
        for sy in (-1, 1):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=0.13,
                                                 location=(sx * (WIDTH / 2 - 0.12), sy * (DEPTH / 2 - 0.12), -0.04))
            foot = bpy.context.object
            foot.name = "foot"
            foot.scale = (1, 1, 0.72)
            finish(foot, gold_, root)
        ring("handle", (sx * (WIDTH / 2 + 0.1), 0, 0.5), 0.2, 0.034, (math.radians(90), math.radians(12) * sx, math.pi / 2), gold_, root)
        box("handle plate", (0.05, 0.2, 0.2), (sx * (WIDTH / 2 + 0.03), 0, 0.68), gold_, root, 0.02)
    # A braided cord along the rim catches small highlights all the way across.
    beads = 74
    for i in range(beads):
        x = (i + 0.5) / beads * WIDTH - WIDTH / 2
        if abs(x) > 0.24:
            studs.append(((x, -DEPTH / 2 - 0.036, BASE - 0.028), (0, -1, 0)))
    big = [s for s in studs if abs(s[0][2] - (BASE - 0.028)) > 1e-6]
    small = [s for s in studs if abs(s[0][2] - (BASE - 0.028)) <= 1e-6]
    rivets(big, gold_, root)
    rivets(small, gold_, root, 0.015)
    # The plate behind the lock, with a keyhole.
    plate = []
    for i in range(48):
        a = i / 48 * math.tau
        r = 0.25 * (1 + 0.075 * math.cos(6 * a))
        plate.append((r * math.sin(a), 0, r * math.cos(a) * 1.08))
    points = [(x, y, z) for y in (0, -0.045) for x, _, z in plate]
    faces = [tuple(range(48)), tuple(reversed(range(48, 96)))]
    faces += [(i, i + 48, (i + 1) % 48 + 48, (i + 1) % 48) for i in range(48)]
    mesh("lock plate", points, faces, gold_, root, 0.014, at=(0, -DEPTH / 2 - 0.035, 0.7))
    ring("lock ring", (0, -DEPTH / 2 - 0.085, 0.68), 0.115, 0.018, (math.pi / 2, 0, 0), gold_, root)
    for name, size, z in (("keyhole", 0.036, 0.705), ("keyhole", 0.0, 0.0)):
        if size:
            bpy.ops.mesh.primitive_cylinder_add(radius=size, depth=0.02, location=(0, -DEPTH / 2 - 0.083, z), rotation=(math.pi / 2, 0, 0))
            finish(bpy.context.object, m["glow lock"], root)
    mesh("keyhole", [(-0.014, 0, 0), (0.014, 0, 0), (0.03, 0, -0.095), (-0.03, 0, -0.095)], [(0, 1, 2, 3)],
         m["glow lock"], root, at=(0, -DEPTH / 2 - 0.0935, 0.69))


STRAPS = (-0.62, 0.62)


def build_lid(hinge, m):
    """Built where it sits when it's closed, then hung from the hinge."""
    wood_, gold_ = m["wood"], m["gold"]
    boards = 9
    for i in range(boards):
        a, b = math.pi * i / boards, math.pi * (i + 1) / boards
        gap = 0.009
        lid_band("lid board", -WIDTH / 2 + 0.01, WIDTH / 2 - 0.01, -WALL, 0, wood_, hinge, 0.012, a + gap, b - gap, 8)
    lid_band("lid lining", -WIDTH / 2 + WALL, WIDTH / 2 - WALL, -WALL - 0.012, -WALL, m["velvet"], hinge, 0, 0.05, math.pi - 0.05)
    for sx in (-1, 1):
        # Rounded ends.
        points = [(0, 0, 0)] + [tuple(lid_curve(math.pi * i / 40, -0.004)) for i in range(41)]
        points += [(WALL, p[1], p[2]) for p in points]
        n = 42
        faces = [(0, i + 1, i) for i in range(1, 41)] + [(n, n + i, n + i + 1) for i in range(1, 41)]
        faces += [(i, i + 1, n + i + 1, n + i) for i in range(1, 41)]
        faces += [(0, 1, n + 1, n), (0, n, n + 41, 41)]
        points = [(p[0] * -sx, p[1], p[2]) for p in points]
        mesh("lid end", points, faces, wood_, hinge, 0, at=(sx * (WIDTH / 2 - 0.004), 0, BASE))
        lid_band("lid corner", sx * (WIDTH / 2 - 0.1), sx * (WIDTH / 2 + 0.032), -0.02, 0.034, gold_, hinge, 0.012)
        lid_band("lid end trim", sx * (WIDTH / 2 + 0.002), sx * (WIDTH / 2 + 0.03), -0.13, 0.0, gold_, hinge, 0.008)
    studs = []
    for x in STRAPS:
        lid_band("lid strap", x - 0.1, x + 0.1, -0.01, 0.034, gold_, hinge, 0.012)
    for x in (*STRAPS, -WIDTH / 2 + 0.034, WIDTH / 2 - 0.034):
        for k in range(1, 12):
            angle = math.pi * k / 12
            p, q = lid_curve(angle, 0.036), lid_curve(angle, 0.2)
            studs.append(((x, p.y, p.z + BASE), tuple(q - p)))
    rivets(studs, gold_, hinge)
    t = 0.036
    for y in (-DEPTH / 2 - t / 2 + 0.002, DEPTH / 2 + t / 2 - 0.002):
        box("lid rim", (WIDTH + 2 * t, t, 0.13), (0, y, BASE + 0.075), gold_, hinge)
    for x in (-WIDTH / 2 - t / 2 + 0.002, WIDTH / 2 + t / 2 - 0.002):
        box("lid rim", (t, DEPTH, 0.13), (x, 0, BASE + 0.075), gold_, hinge)
    # A sun on the lid, like the one on the gate's doors.
    angle = 0.62
    center, away = lid_curve(angle, 0.02), lid_curve(angle, 0.3) - lid_curve(angle, 0.02)
    turn = away.to_track_quat("Z", "X")
    sun = bpy.data.objects.new("sun", None)
    bpy.context.collection.objects.link(sun)
    sun.parent, sun.location = hinge, (0, center.y, center.z + BASE)
    sun.rotation_euler = turn.to_euler()
    points, faces = [(0, 0, 0.05)], []
    rays = 16
    for i in range(rays * 2):
        a = i / (rays * 2) * math.tau
        r = 0.13 if i % 2 else (0.25 if i % 4 else 0.2)
        points += [(r * math.cos(a), r * math.sin(a), 0.016 if i % 2 else 0.012)]
    faces = [(0, i + 1, (i + 1) % (rays * 2) + 1) for i in range(rays * 2)]
    mesh("sun rays", points, faces, gold_, sun)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=20, radius=0.105)
    disc = bpy.context.object
    disc.scale = (1, 1, 0.5)
    disc.location = (0, 0, 0.03)
    finish(disc, gold_, sun)
    ring("sun ring", (0, 0, 0.045), 0.118, 0.014, (0, 0, 0), gold_, sun)

    # The hasp, on a hinge of its own.
    hasp = bpy.data.objects.new("hasp", None)
    bpy.context.collection.objects.link(hasp)
    hasp.parent, hasp.location = hinge, (0, -DEPTH / 2 - 0.05, BASE + 0.13)
    box("hasp plate", (0.2, 0.034, 0.42), (0, -0.02, -0.2), gold_, hasp, 0.014)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.034, depth=0.24, rotation=(0, math.pi / 2, 0))
    finish(bpy.context.object, gold_, hasp)
    return hasp


def build_treasure(root, m):
    """Coins, heaped up and turned every way, with a few gems."""
    pick = random.Random(4)
    data = []
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.088, depth=0.016)
    coin = bpy.context.object
    finish(coin, m["coin"], None, 0.004)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.078, minor_radius=0.0065, major_segments=40, minor_segments=8, location=(0, 0, 0.008))
    edge = bpy.context.object
    finish(edge, m["coin"])
    bpy.ops.mesh.primitive_uv_sphere_add(segments=6, ring_count=4, radius=0.034, location=(0, 0, 0.008))
    star = bpy.context.object
    star.scale = (1, 1, 0.25)
    finish(star, m["coin"])
    bpy.ops.object.select_all(action="DESELECT")
    for part in (edge, star, coin):
        part.select_set(True)
    bpy.context.view_layer.objects.active = coin
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
    coin_data = coin.data
    bpy.data.objects.remove(coin)

    def heap(x, y):
        across, deep = x / (WIDTH / 2 - WALL), y / (DEPTH / 2 - WALL)
        return BASE - 0.46 + 0.34 * (1 - across**2) * (1 - 0.55 * deep**2) + 0.05 * math.sin(7 * x) * math.cos(8 * y)

    for i in range(1500):
        x = pick.uniform(-1, 1) * (WIDTH / 2 - WALL - 0.09)
        y = pick.uniform(-1, 1) * (DEPTH / 2 - WALL - 0.09)
        coin = bpy.data.objects.new("coin", coin_data)
        bpy.context.collection.objects.link(coin)
        coin.parent = root
        coin.location = (x, y, heap(x, y) - pick.random() * 0.09)
        tilt = 0.38 if pick.random() < 0.85 else 1.3
        coin.rotation_euler = Euler((pick.gauss(0, tilt), pick.gauss(0, tilt), pick.random() * 6.3))
    flying = []
    for i in range(70):
        coin = bpy.data.objects.new("flying coin", coin_data)
        bpy.context.collection.objects.link(coin)
        coin.hide_render = True
        flying.append(coin)
    for i in range(26):
        x, y = pick.uniform(-0.85, 0.85), pick.uniform(-0.5, 0.4)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=pick.uniform(0.05, 0.085), location=(x, y, heap(x, y) + 0.03))
        stone = bpy.context.object
        stone.rotation_euler = (pick.random() * 3, pick.random() * 3, pick.random() * 3)
        stone.name = "heap gem"
        finish(stone, m[("ruby", "emerald", "sapphire")[i % 3]], root, smooth=False)
    return flying


# ---------- the whole thing ----------
def area(name, at, look, size, power, color, visible=False):
    data = bpy.data.lights.new(name, "AREA")
    data.shape, data.size, data.size_y = "RECTANGLE", *size
    data.energy, data.color = power, color
    light = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(light)
    light.location = at
    light.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    light.visible_camera = visible
    return light


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    materials = {
        "wood": wood(),
        "gold": gold(),
        "coin": gold("coin", (1.0, 0.60, 0.15), 0.6, (0.1, 0.25), 0.1, 9),
        "velvet": velvet(),
        "ruby": gem("ruby", (0.9, 0.02, 0.05)),
        "emerald": gem("emerald", (0.02, 0.75, 0.25)),
        "sapphire": gem("sapphire", (0.03, 0.12, 0.95)),
        "glow": glow(),
        "portal": portal(),
    }
    lock = glow()
    lock.name = "glow lock"
    materials["glow lock"] = lock

    root = bpy.data.objects.new("chest", None)
    hinge = bpy.data.objects.new("hinge", None)
    for thing in (root, hinge):
        scene.collection.objects.link(thing)
    hinge.parent = root
    build_body(root, materials)
    front = [thing for thing in root.children_recursive]
    hasp = build_lid(hinge, materials)
    # Hang everything on the lid from the hinge, without moving it.
    hinge.location = HINGE
    for child in hinge.children:
        child.matrix_parent_inverse = Matrix.Translation(-HINGE)
    flying = build_treasure(root, materials)
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, BASE - 0.045))
    pool = bpy.context.object
    pool.data.transform(Matrix.Diagonal((WIDTH - 2 * WALL, DEPTH - 2 * WALL, 1, 1)))
    finish(pool, materials["portal"], root)
    for thing in front:
        behind = "lining" in thing.name or "floor" in thing.name or (thing.location.y > 0.3 and "side" not in thing.name)
        thing.pass_index = 0 if behind else 1
    for material in materials.values():
        mark_front(material)

    # The light in the chest: over the coins, unseen itself, so it shines on everything around it.
    inner = area("inner", (0, 0.05, BASE - 0.05), (0, 0.05, 3), (WIDTH - 0.4, DEPTH - 0.4), 0, (1, 0.50, 0.14))
    down = area("inner down", (0, 0.05, BASE + 0.12), (0, 0.05, 0), (WIDTH - 0.5, DEPTH - 0.5), 0, (1, 0.58, 0.2))
    for light in (inner, down):
        light.parent = root

    # A sunset studio, to match the page: a big warm key, a cool edge and long strips to reflect.
    area("key", (-3.2, -4.2, 4.6), (0, 0, 0.8), (2.2, 2.2), 620, (1, 0.88, 0.74))
    area("fill", (4.4, -3.6, 1.8), (0, 0, 0.7), (2.4, 3.2), 150, (1, 0.72, 0.56))
    area("edge", (3.4, 3.6, 3.4), (0, 0, 0.9), (1.2, 3), 420, (0.72, 0.82, 1))
    area("edge left", (-3.8, 3.0, 2.4), (0, 0, 0.9), (1, 3), 300, (1, 0.62, 0.42))
    area("strip", (0, -4.4, 0.4), (0, 0, 0.6), (5, 0.35), 70, (1, 0.9, 0.78))
    world = bpy.data.worlds.new("world")
    scene.world = world
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    sky = ramp(nodes, (0.0, (0.10, 0.035, 0.025)), (0.48, (0.55, 0.22, 0.12)), (0.56, (0.85, 0.48, 0.30)), (1.0, (0.30, 0.22, 0.30)))
    split = nodes.new("ShaderNodeSeparateXYZ")
    links.new(nodes.new("ShaderNodeTexCoord").outputs["Generated"], split.inputs[0])
    links.new(math_node(nodes, links, "ADD", math_node(nodes, links, "MULTIPLY", split.outputs[2], 0.5), 0.5), sky.inputs[0])
    background = nodes["Background"]
    links.new(sky.outputs[0], background.inputs["Color"])
    background.inputs["Strength"].default_value = 0.55

    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    return {
        "scene": scene, "root": root, "hinge": hinge, "hasp": hasp, "camera": camera,
        "inner": inner.data, "down": down.data, "flying": flying, "heap": [thing for thing in root.children if thing.name.startswith(("heap gem", "coin"))], "pool": pool, "materials": materials,
        "lock": lock.node_tree.nodes["light"].inputs["Strength"],
    }


def aim(camera, at, look, lens):
    camera.location = at
    camera.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    camera.data.lens = lens


def set_up_render(scene, size, samples):
    scene.render.engine = "CYCLES"
    cycles = scene.cycles
    cycles.device, cycles.samples = "CPU", samples
    cycles.use_adaptive_sampling, cycles.adaptive_threshold = True, 0.02
    cycles.use_denoising, cycles.denoiser = True, "OPENIMAGEDENOISE"
    cycles.max_bounces, cycles.transmission_bounces, cycles.glossy_bounces = 8, 6, 5
    cycles.caustics_reflective = cycles.caustics_refractive = False
    cycles.sample_clamp_indirect = 6
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.use_persistent_data = True
    layer = scene.view_layers[0]
    if "front" not in layer.aovs:
        aov = layer.aovs.add()
        aov.name, aov.type = "front", "VALUE"
    scene.render.image_settings.media_type = "MULTI_LAYER_IMAGE"
    scene.render.image_settings.file_format = "OPEN_EXR_MULTILAYER"
    scene.render.image_settings.color_depth = "16"
