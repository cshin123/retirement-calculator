"""Films the chest. It needs bpy, numpy and Pillow in Python, and ffmpeg.

    python art/chest/film.py open /tmp/chest 0 180   # the big opening, any range of frames
    python art/chest/film.py taps /tmp/chest         # the chest on the page, and the first two taps
    python art/chest/film.py portal /tmp/chest       # the light it leads to
    python art/chest/film.py track /tmp/chest        # where the chest's mouth is in each frame
    python art/chest/film.py finish /tmp/chest       # makes the files in assets/chest/

Each frame has three pictures: color, how solid it is, and which parts are the chest's front, which
the page goes behind. The page puts them together, because videos can't be see-through everywhere.
"""

import math
import os
import random
import re
import subprocess
import sys
from multiprocessing import Pool

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import bpy
import chest as model
from mathutils import Vector

FPS = 60
SECONDS = 3.0
FILM_SIZE = 960
#: Seconds that the glow takes to come and go, and how much smaller it's worked out than the film.
GLOW_LINGERS, GLOW_SHRINK = 0.045, 4
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../..")
#: How much farther back the still of the light is seen from than the film's last frame.
PORTAL_SCALE = 1.6
MOUTH = Vector((0, 0, model.BASE))

HOME = dict(at=(-1.5, -6.6, 2.9), look=(0, 0, 1.0), lens=52)


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def smooth(a, b, x):
    t = clamp((x - a) / (b - a))
    return t * t * t * (t * (6 * t - 15) + 10)


def mix(a, b, t):
    return a + (b - a) * t


def spring(t, rate, damp):
    """From 0 to 1 with a bounce past it."""
    return 1 - math.exp(-damp * t) * (math.cos(rate * t) + damp / rate * math.sin(rate * t)) if t > 0 else 0.0


def light(c, lid, power, lock):
    c["hinge"].rotation_euler[0] = -math.radians(lid)
    c["inner"].energy = power
    c["down"].energy = power * 0.45
    c["lock"].default_value = lock


def hide_portal(c):
    c["pool"].hide_render = True


# ---------- the first two taps, small, for the page ----------
def pose_tap(c, taps, t):
    """`t` seconds after a tap. `taps` is how many so far, and 0 is the chest left alone."""
    hide_portal(c)
    rest = (0, 4.5, 8.5)
    kick = (0, 15, 24)[taps]
    before = rest[max(0, taps - 1)]
    settle = mix(before, rest[taps], smooth(0, 0.3, t))
    pop = kick * math.sin(clamp(t / 0.34) * math.pi) ** 0.8 if t < 0.34 else 5 * taps * math.sin(clamp((t - 0.34) / 0.2) * math.pi)
    lid = settle + max(0, pop)
    shake = math.exp(-t * 6) * (1 if taps else 0)
    root = c["root"]
    root.rotation_euler = (math.radians(-3.5 * shake * math.sin(t * 21)), math.radians(6 * shake * math.sin(t * 27)), 0)
    root.location = (0, 0, 0.3 * taps**0.5 * max(0, math.sin(clamp(t / 0.3) * math.pi)) if taps else 0)
    glow = (0, 16, 45)[taps] * (1 + 2.2 * math.exp(-t * 5)) * smooth(-0.02, 0.1, t) if taps else 0
    light(c, lid, glow, (0, 2, 4)[taps])
    c["hasp"].rotation_euler[0] = -math.radians(min(75, lid * 5))
    model.aim(c["camera"], **HOME)


# ---------- the big opening ----------
class Coin:
    """Thrown out by the burst, hangs in the air, then follows the page back in."""

    def __init__(self, thing, pick):
        self.thing = thing
        self.start = Vector((pick.uniform(-0.7, 0.7), pick.uniform(-0.35, 0.35), model.BASE - 0.1))
        around, up = pick.uniform(0, math.tau), pick.uniform(1.1, 3.1)
        away = pick.uniform(0.3, 1.9)
        self.reach = Vector((away * math.cos(around), away * math.sin(around) * 0.9, up))
        self.leaves = pick.uniform(0.34, 0.62)
        self.returns = pick.uniform(1.35, 1.8)
        self.spin = Vector([pick.uniform(-11, 11) for _ in range(3)])
        self.turn = Vector([pick.uniform(0, 6) for _ in range(3)])

    def pose(self, t):
        self.thing.hide_render = not self.leaves < t < self.returns + 0.55
        if self.thing.hide_render:
            return
        out = 1 - math.exp(-3.6 * (t - self.leaves))
        at = self.start + self.reach * out - Vector((0, 0, 0.35 * (t - self.leaves) ** 2))
        back = clamp((t - self.returns) / 0.55) ** 2
        swirl = 2.6 * back
        offset = (at - MOUTH) * (1 - back)
        x, y = offset.x, offset.y
        offset.x, offset.y = x * math.cos(swirl) - y * math.sin(swirl), x * math.sin(swirl) + y * math.cos(swirl)
        self.thing.location = MOUTH + offset
        self.thing.rotation_euler = self.turn + self.spin * out * 0.8 + self.spin * back


def pose_open(c, coins, t):
    shiver = smooth(0, 0.12, t) * (1 - smooth(0.28, 0.4, t))
    lift = 0.10 * math.sin(clamp((t - 0.3) / 0.45) * math.pi)
    root = c["root"]
    root.rotation_euler = (math.radians(1.6 * shiver * math.sin(t * 74)), math.radians(2.6 * shiver * math.sin(t * 61)), 0)
    root.location = (0.012 * shiver * math.sin(t * 90), 0, lift)
    crack = mix(8.5, 13, smooth(0, 0.28, t)) + 1.2 * shiver * math.sin(t * 80)
    lid = mix(crack, 112, spring(max(0, t - 0.3), 7.5, 5.2))
    burst = math.exp(-((t - 0.46) / 0.16) ** 2)
    light(c, lid, 45 + 60 * smooth(0, 0.3, t) + 420 * burst + 60 * smooth(0.9, 1.6, t), 4 + 9 * smooth(0, 0.3, t))
    c["hasp"].rotation_euler[0] = -math.radians(mix(43, 168, smooth(0.32, 0.72, t)))

    pool = c["pool"]
    pool.hide_render = t < 0.62
    nodes = c["materials"]["portal"].node_tree.nodes
    nodes["turn"].outputs[0].default_value = 1.5 * t + 1.1 * t * t
    nodes["cover"].inputs[0].default_value = smooth(0.62, 1.15, t)
    nodes["light"].inputs["Strength"].default_value = 1.1 * smooth(0.62, 1.25, t)
    # The light rises over the treasure and hides it.
    for thing in c["heap"]:
        thing.hide_render = t > 1.16
    for coin in coins:
        coin.pose(t)

    # Up and over, then straight down into the light.
    rise = smooth(0.45, 2.15, t)
    dive = clamp((t - 1.75) / 1.25) ** 2.1
    start, look = Vector(HOME["at"]), Vector(HOME["look"])
    pitch = mix(math.asin((start.z - look.z) / (start - look).length), math.radians(89.5), rise**1.25)
    turn = mix(math.atan2(start.x - look.x, -(start.y - look.y)), 0, smooth(0.3, 1.9, t))
    far = mix(mix((start - look).length, 5.4, smooth(0.3, 1.5, t)), 0.95, dive)
    look = look.lerp(MOUTH, smooth(0.3, 1.5, t))
    at = look + far * Vector((math.sin(turn) * math.cos(pitch), -math.cos(turn) * math.cos(pitch), math.sin(pitch)))
    model.aim(c["camera"], at, look, HOME["lens"])


# ---------- pictures ----------
def render(c, name, folder):
    path = os.path.join(folder, f"{name}.exr")
    c["scene"].render.filepath = path
    bpy.ops.render.render(write_still=True)


def key(c, pose, frame, step):
    """Poses three moments, so that the blur of moving things follows what they really do."""
    scene = c["scene"]
    things = [c["root"], c["hinge"], c["hasp"], c["camera"], *c["flying"]]
    for thing in things:
        thing.animation_data_clear()
    scene.frame_set(frame)
    hidden = None
    for offset in (-1, 1, 0):
        pose(max(0, (frame + offset * 0.5) * step))
        for thing in things:
            thing.keyframe_insert("location", frame=frame + offset * 0.5)
            thing.keyframe_insert("rotation_euler", frame=frame + offset * 0.5)
        hidden = [thing.hide_render for thing in c["flying"]]
    scene.frame_set(frame)
    for thing, is_hidden in zip(c["flying"], hidden):
        thing.hide_render = is_hidden


def shoot_open(folder, first, last, samples=48, size=FILM_SIZE):
    c = model.build()
    model.set_up_render(c["scene"], (size, size), samples)
    c["scene"].render.use_motion_blur = True
    c["scene"].render.motion_blur_shutter = 1
    pick = random.Random(11)
    coins = [Coin(thing, pick) for thing in c["flying"]]
    for frame in range(first, last):
        if os.path.exists(os.path.join(folder, f"open-{frame:03d}.exr")):
            continue
        key(c, lambda t: pose_open(c, coins, t), frame, 1 / FPS)
        render(c, f"open-{frame:03d}", folder)


TAP_FRAMES = 14
TAP_FPS = 24


def shoot_taps(folder, samples=96, size=480):
    c = model.build()
    model.set_up_render(c["scene"], (size, size), samples)
    c["scene"].render.use_motion_blur = True
    render_at = [(0, 0)] + [(taps, i) for taps in (1, 2) for i in range(TAP_FRAMES)]
    for taps, i in render_at:
        key(c, lambda t: pose_tap(c, taps, t), i, 1 / TAP_FPS)
        render(c, f"tap-{taps}-{i:02d}", folder)


def shoot_portal(folder, size=1100):
    """The light at the end of the film, seen from farther back, so it can be turned on a screen."""
    c = model.build()
    model.set_up_render(c["scene"], (size, size), 32)
    for thing in c["scene"].objects:
        if thing.type in ("MESH", "LIGHT") and thing is not c["pool"]:
            thing.hide_render = True
    pose_open(c, [], SECONDS)
    c["pool"].hide_render = False
    for thing in (*c["heap"], *c["flying"]):
        thing.hide_render = True
    c["pool"].data.transform(model.Matrix.Diagonal((3, 3, 1, 1)))
    camera = c["camera"]
    camera.location = MOUTH + (camera.location - MOUTH) * PORTAL_SCALE
    render(c, "portal", folder)


def save_track():
    """Where the chest's mouth is in each frame, from 0 to 1 across and down, for the page to follow."""
    from bpy_extras.object_utils import world_to_camera_view

    c = model.build()
    scene = c["scene"]
    scene.render.resolution_x = scene.render.resolution_y = FILM_SIZE
    rows = []
    for frame in range(int(SECONDS * FPS)):
        pose_open(c, [], frame / FPS)
        bpy.context.view_layer.update()
        at = world_to_camera_view(scene, c["camera"], c["root"].matrix_world @ MOUTH)
        side = world_to_camera_view(scene, c["camera"], c["root"].matrix_world @ (MOUTH + Vector((1, 0, 0))))
        rows.append([round(at.x, 3), round(1 - at.y, 3), round(abs(side.x - at.x), 3)])
    lines = ",\n".join("  [" + ", ".join(f"{v:g}" for v in row) + "]" for row in rows)
    with open(os.path.join(ROOT, "src/ui/chest-track.js"), "w") as file:
        file.write(
            "/* Made by art/chest/film.py. For each frame of the chest's film, where its mouth is: how far\n"
            "   across, how far down, and half its width, all as shares of the picture. */\n"
            f"export const FRAMES_PER_SECOND = {FPS};\nexport const MOUTH_TRACK = [\n{lines},\n];\n"
        )


def picture(frame):
    return (np.clip(frame, 0, 1) * 255 + 0.5).astype(np.uint8)


def see_through(shown, solid):
    """For the page: light can't be added to it from a picture, so the glow is pale enough to brighten it."""
    size = len(solid)
    across = np.minimum(np.arange(size), np.arange(size)[::-1]) / size
    fade = np.interp(np.minimum(across[:, None], across), (0, 0.2), (0, 1))
    glow = np.clip(shown.max(-1) * 1.3, 0, 1) * fade * (1 - solid)
    pale = np.array([1, 0.94, 0.72], np.float32)
    cover = solid + glow
    color = shown * solid[..., None] + pale * glow[..., None]
    return np.dstack([color / np.maximum(cover, 1e-4)[..., None], cover])


def film_glow(shot):
    from develop import glow_of

    path, t, mouth = shot
    beam = 0.2 + 0.4 * smooth(0.3, 0.5, t) - 0.25 * smooth(1.7, 2.4, t) - 0.35 * smooth(2.4, 3, t)
    halo = glow_of(path, beam=max(0, beam), source=mouth).astype(np.float32)
    size = FILM_SIZE // GLOW_SHRINK
    return halo.reshape(size, GLOW_SHRINK, size, GLOW_SHRINK, 3).mean((1, 3))


def film_frame(shot):
    """One frame with its masks beside it."""
    from develop import develop
    from PIL import Image
    from scipy.ndimage import zoom

    path, halo = shot
    half = FILM_SIZE // 2
    halo = zoom(halo, (GLOW_SHRINK, GLOW_SHRINK, 1), order=1, mode="nearest", grid_mode=True)
    shown, solid, front = develop(path, halo=halo)
    masks = [np.asarray(Image.fromarray(picture(m)).resize((half, half), Image.LANCZOS)) for m in (solid, front)]
    return np.hstack([picture(shown), np.repeat(np.vstack(masks)[..., None], 3, 2)])


def finish(folder):
    from develop import develop
    from PIL import Image

    assets = os.path.join(ROOT, "assets/chest")
    os.makedirs(assets, exist_ok=True)
    path = lambda name: os.path.join(folder, name)

    # The film: color on the left, and on the right how solid it is, over the chest's front.
    half = FILM_SIZE // 2
    frames = int(SECONDS * FPS)
    ffmpeg = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{FILM_SIZE + half}x{FILM_SIZE}",
         "-r", str(FPS), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264",
         "-crf", "20", "-preset", "veryslow", "-refs", "4", "-level", "4.2", "-color_primaries", "bt709", "-color_trc", "bt709",
         "-colorspace", "bt709", "-movflags", "+faststart", os.path.join(assets, "open.mp4")], stdin=subprocess.PIPE)
    from scipy.ndimage import gaussian_filter1d

    track = read_track()
    paths = [path(f"open-{i:03d}.exr") for i in range(frames)]
    with Pool() as pool:
        glows = np.stack(pool.map(film_glow, [(paths[i], i / FPS, track[i]) for i in range(frames)]))
        # A spinning coin catches the light for one frame at a time, which would make its beams flicker.
        glows = gaussian_filter1d(glows, GLOW_LINGERS * FPS, axis=0, mode="nearest")
        for whole in pool.imap(film_frame, zip(paths, glows)):
            ffmpeg.stdin.write(whole.tobytes())
    ffmpeg.stdin.close()
    if ffmpeg.wait():
        raise SystemExit("ffmpeg stopped")

    # The chest on the page: resting, then each tap's frames, in rows of six.
    size, across = 360, 6
    names = ["tap-0-00"] + [f"tap-{taps}-{i:02d}" for taps in (1, 2) for i in range(TAP_FRAMES)]
    sheet = Image.new("RGBA", (size * across, size * -(-len(names) // across)))
    for i, name in enumerate(names):
        shown, solid, _ = develop(path(f"{name}.exr"), beam=0.18, source=track[0], glow=0.8)
        still = Image.fromarray(picture(see_through(shown, solid)), "RGBA").resize((size, size), Image.LANCZOS)
        sheet.paste(still, (i % across * size, i // across * size))
        if i == 0:
            still.save(os.path.join(assets, "chest.webp"), quality=88, method=6)
    sheet.save(os.path.join(assets, "taps.webp"), quality=80, method=6)

    shown, _, _ = develop(path("portal.exr"))
    Image.fromarray(picture(shown)).save(os.path.join(assets, "light.webp"), quality=84, method=6)


def read_track():
    with open(os.path.join(ROOT, "src/ui/chest-track.js")) as file:
        return [tuple(float(v) for v in row.split(",")[:2]) for row in re.findall(r"^  \[(.+)\],$", file.read(), re.M)]


def main():
    what, folder = sys.argv[1:3]
    os.makedirs(folder, exist_ok=True)
    if what == "open":
        shoot_open(folder, int(sys.argv[3]), int(sys.argv[4]))
    elif what == "taps":
        shoot_taps(folder)
    elif what == "portal":
        shoot_portal(folder)
    elif what == "track":
        save_track()
    elif what == "finish":
        finish(folder)


if __name__ == "__main__":
    main()
