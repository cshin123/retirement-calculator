"""Plays the fanfare for the island's gate with an orchestra of recorded instruments, in a concert hall.

    python art/fanfare/fanfare.py assets/fanfare /path/to/TinySOL

The brass is TinySOL: real players at Ircam, one recording for each note and loudness (CC BY 4.0,
https://doi.org/10.5281/zenodo.3685367). Unpack its TinySOL.tar.gz and give the folder that has Brass in it.
The rest is the MuseScore General sound library (MIT). On Debian and Ubuntu:
apt install fluidsynth musescore-general-soundfont-lossless. It also needs numpy, scipy and ffmpeg.

There's one recording for each key that the island's tunes are in, since the tune follows the fanfare
straight on. The first big chord comes LEAD seconds in, which has to match FANFARE in src/island/tunes.js.
"""

import functools
import glob
import os
import random
import struct
import subprocess
import sys
import tempfile
import warnings
from multiprocessing import Pool

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, sosfilt

LIBRARY = "/usr/share/sounds/sf2/MuseScore_General_Full.sf2"
warnings.filterwarnings("ignore", category=wavfile.WavFileWarning)  # Fluidsynth adds a note about itself.

TINYSOL = sys.argv[2] if len(sys.argv) > 2 else "TinySOL"
RATE = 44_100
BPM = 72
LEAD = 5.3
#: Seconds it takes the recorded notes to speak.
EARLY = 0.03
SECONDS = 20.5
CREDIT = "Brass: TinySOL by Cella, Ghisi, Lostanlen, Levy, Fineberg and Maresz, CC BY 4.0, edited"
#: Half steps from D, for each tune.
KEYS = {"sunset": 0, "morning": -2, "night": 3}

# ---------- the score ----------
# Everything is in D, in beats from the first big chord: [beat, notes, beats long, how hard, shape].
# How hard is 0 to 1. The shape is how a held note moves: see SHAPES.

HORN_CALL = [
    [-5.9, "A3", 0.8, 0.6, "swell"],
    [-5.05, "D4", 1.6, 0.68, "swell"],
    [-3.4, "E4", 0.7, 0.7, "swell"],
    [-2.65, "A4", 2.5, 0.8, "rise"],
]
TRUMPETS = [
    [-0.75, "A4", 0.2, 0.72, "short"],
    [-0.5, "A4", 0.2, 0.78, "short"],
    [-0.25, "A4", 0.2, 0.86, "short"],
    [0, "F#4 A4 D5", 1.42, 1, "bold"],
    [1.5, "F#4 A4 D5", 0.2, 0.8, "short"],
    [1.75, "F#4 A4 D5", 0.2, 0.84, "short"],
    [2, "A4 D5 A5", 1.85, 1, "bold"],
    [4, "A#4 D5 A#5", 1.4, 1, "bold"],
    [5.5, "A#4 D5 A5", 0.45, 0.85, "bold"],
    [6, "C5 E5 G5", 1.4, 1, "bold"],
    [7.5, "C5 E5 G5", 0.2, 0.84, "short"],
    [7.75, "C5 E5 G5", 0.2, 0.9, "short"],
    [8, "D5 F#5 A5", 3.1, 1, "last"],
]
HORNS = [
    [0, "D4 F#4 A4", 1.9, 0.95, "bold"],
    [2, "A3 D4 F#4", 0.95, 0.9, "bold"],
    [3, "B3 D4 G4", 0.95, 0.9, "bold"],
    [4, "A#3 D4 F4", 0.95, 0.95, "bold"],
    [5, "A#3 D4 G4", 0.95, 0.9, "bold"],
    [6, "C4 E4 G4", 0.95, 0.95, "bold"],
    [7, "C4 E4 A4", 0.95, 0.92, "bold"],
    [8, "D4 F#4 A4", 3.2, 1, "last"],
]
TROMBONES = [
    [-0.25, "A2 A3", 0.2, 0.7, "short"],
    [0, "D3 A3 D4", 3.4, 0.95, "bold"],
    [3.5, "C3 G3 C4", 0.45, 0.85, "short"],
    [4, "A#2 F3 D4", 1.9, 0.95, "bold"],
    [6, "C3 G3 E4", 1.45, 0.95, "bold"],
    [7.5, "C3 G3 E4", 0.2, 0.85, "short"],
    [7.75, "C3 G3 E4", 0.2, 0.9, "short"],
    [8, "D3 A3 D4", 3.2, 1, "last"],
]
TUBA = [
    [0, "D2", 3.4, 0.9, "bold"],
    [3.5, "C2", 0.45, 0.85, "bold"],
    [4, "A#1", 1.9, 0.9, "bold"],
    [6, "C2", 1.9, 0.9, "bold"],
    [8, "D2", 3.2, 0.95, "last"],
]
BASSES = [
    [-6.3, "D2", 6.2, 0.8, "rise"],
    [0, "D2", 3.45, 0.9, "bold"],
    [3.5, "C2", 0.48, 0.9, "bold"],
    [4, "A#1", 1.95, 0.9, "bold"],
    [6, "C2", 1.95, 0.9, "bold"],
    [8, "D2", 7.2, 0.9, "melt"],
]
CELLOS = [
    [-6.3, "D3", 2.9, 0.62, "swell"],
    [-3.3, "D3 A3", 3.2, 0.62, "rise"],
    [0, "D3 A3", 3.45, 0.9, "bold"],
    [3.5, "C3 G3", 0.48, 0.9, "bold"],
    [4, "A#2 F3", 1.95, 0.9, "bold"],
    [6, "C3 G3", 1.95, 0.9, "bold"],
    [8, "D3 A3", 7.2, 0.9, "melt"],
]
VIOLAS = [
    [-4.4, "A3 D4", 2.4, 0.62, "swell"],
    [-1.9, "A3 C#4 E4", 1.8, 0.62, "rise"],
    [0, "A3 D4 F#4", 3.95, 0.85, "bold"],
    [4, "A#3 D4 F4", 1.95, 0.85, "bold"],
    [6, "C4 E4 G4", 1.95, 0.85, "bold"],
    [8, "A3 D4 F#4", 7.2, 0.85, "melt"],
]
SHIMMER = [  # Violins, with the bow trembling.
    [-4.4, "A4 D5", 2.4, 0.55, "swell"],
    [-1.9, "A4 C#5 E5", 1.8, 0.6, "rise"],
    [0, "D5 F#5", 3.0, 0.8, "bold"],
    [4, "D5 F5", 1.95, 0.8, "bold"],
    [6, "E5 G5", 1.0, 0.8, "bold"],
]
VIOLINS = [
    [0, "A5", 1.95, 0.9, "bold"],
    [2, "D6", 1.0, 0.95, "bold"],
    [4, "D6", 1.45, 0.95, "bold"],
    [5.5, "C6", 0.45, 0.85, "bold"],
    [6, "E6", 0.95, 0.95, "bold"],
    [8, "D5 A5", 7.2, 0.95, "melt"],
    [8, "F#6", 5.6, 0.85, "melt"],
]
RUNS = [  # Up to each new chord.
    [-1, "A4 B4 C#5 D5 E5 F#5 G5 G#5", 1, 0.75],
    [3, "D5 E5 F#5 G5 A5 B5 C6 C#6", 1, 0.85],
    [7, "G5 A5 A#5 B5 C6 C#6 D6 E6", 1, 0.95],
]
BELLS = [[0, "D6 A6", 1, 0.5], [4, "D6 F6", 1, 0.45], [6, "E6 G6", 1, 0.5], [8, "D6 A6", 2, 0.65], [8.5, "F#6", 1, 0.45], [9, "A6", 1, 0.4]]
CHIMES = [[0, "D4", 4, 0.55], [8, "D4", 5, 0.75]]
TIMPANI = [
    [0, "D2", 1, 1], [1.5, "D2", 0.2, 0.55], [1.75, "D2", 0.2, 0.6], [2, "D2", 1, 0.85],
    [3.5, "C2", 0.4, 0.8], [4, "A#1", 1, 0.95], [5.5, "A#1", 0.4, 0.7], [6, "C2", 0.9, 0.95],
    [7, "A2", 0.25, 0.6], [7.25, "A2", 0.25, 0.7], [7.5, "A2", 0.25, 0.8], [7.75, "A2", 0.25, 0.9], [8, "D2", 1, 1],
]  # fmt: skip
#: Rolls: [from, to, note, how hard at the start, and at the end].
TIMPANI_ROLLS = [[-4.2, -0.06, "A1", 0.1, 0.82], [8.6, 11.1, "D2", 0.35, 0.62]]
CYMBAL_ROLLS = [[-3.6, -0.05, 0.04, 0.5], [6.6, 7.95, 0.06, 0.45]]
CRASHES = [[0, 0.95], [4, 0.6], [8, 1]]

# ---------- the players ----------
#: Seconds since a held note began, and its whole length, to how strongly it's played.
SHAPES = {
    "short": lambda t, d: 1.0,
    # Struck, then eased off so others can be heard, then leaning into the next one.
    "bold": lambda t, d: 1 - 0.24 * smooth(0.04, 0.3, t) + 0.2 * smooth(0.45 * d, d, t),
    "swell": lambda t, d: 0.45 + 0.55 * np.sin(np.pi * min(1, max(0, t / d)) ** 0.8),
    "rise": lambda t, d: 0.35 + 0.75 * (t / d) ** 1.7,
    "last": lambda t, d: 1 - 0.3 * smooth(0.05, 0.45, t) + 0.28 * smooth(0.5, 0.62 * d, t) - 0.5 * smooth(0.72 * d, d, t),
    "melt": lambda t, d: 1 - 0.22 * smooth(0.05, 0.6, t) - 0.7 * smooth(0.3 * d, d, t) ** 0.8,
}

LOUD = 2  # Turns the loudness and the color of a held note together.
WOODWINDS, STRINGS = 17, {"violins": 21, "seconds": 26, "violas": 31, "cellos": 41, "basses": 51}


def smooth(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def pitch(name):
    return {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}[name[0]] + ("#" in name) + 12 * (int(name[-1]) + 1)


class Player:
    """One player, or a desk of them, with a seat in the hall and habits of their own."""

    def __init__(self, name, bank, program, pan, level, far, late=0.0, tune=0.0, is_drums=False, seed=0):
        self.name, self.bank, self.program = name, bank, program
        self.pan, self.level, self.far = pan, level, far
        self.late, self.tune, self.is_drums = late, tune, is_drums
        self.pick = random.Random(f"{name}{seed}")
        self.events = []
        self.phase = self.pick.uniform(0, 6)

    def at(self, beat):
        return LEAD - EARLY + beat * 60 / BPM + self.late

    def add(self, seconds, *data):
        self.events.append((max(0, round(seconds * 1000)), len(self.events), bytes(data)))

    def strike(self, seconds, note, length, hard):
        """`seconds` is counted from the start of the recording."""
        channel = 9 if self.is_drums else 0
        self.add(seconds, 0x90 | channel, note, max(1, min(127, round(hard * 127))))
        self.add(seconds + length, 0x80 | channel, note, 0)

    def hold(self, notes, key, voices=None):
        """Plays written notes. `voices` picks which of a chord's notes this player has, from the top."""
        for beat, names, beats, hard, shape in notes:
            names = names.split()[::-1]
            mine = names if voices is None else [names[min(voice, len(names) - 1)] for voice in voices]
            start = self.at(beat) + self.pick.gauss(0, 0.007)
            length = beats * 60 / BPM + self.pick.gauss(0, 0.012)
            for name in dict.fromkeys(mine):
                self.strike(start, pitch(name) + key, length, hard * self.pick.uniform(0.94, 1.02))
            steps = max(1, int(length / 0.02))
            for step in range(steps):
                t = step * length / steps
                strong = hard * SHAPES[shape](t, length)
                self.add(start + t - 0.004, 0xB0, LOUD, max(1, min(127, round(127 * strong))))
                self.lean(start + t, t)

    def lean(self, seconds, t):
        """Nobody holds a note still: it starts a little low, settles, and wanders all along."""
        cents = self.tune - 14 * np.exp(-t / 0.035) + 2.5 * np.sin(1.9 * seconds + self.phase)
        bend = round(8192 + cents / 200 * 8192)
        self.add(seconds - 0.003, 0xE0, bend & 127, bend >> 7)

    def run(self, runs, key, up=0):
        for beat, names, beats, hard in runs:
            names = names.split()
            for i, name in enumerate(names):
                each = beats * 60 / BPM / len(names)
                strong = hard * (0.6 + 0.4 * i / len(names))
                start = self.at(beat) + i * each + self.pick.gauss(0, 0.006)
                self.add(start - 0.004, 0xB0, LOUD, round(127 * strong))
                self.strike(start, pitch(name) + key + up, each * 1.05, strong)

    def file(self):
        """A MIDI file whose ticks are thousandths of a second."""
        bend = round(8192 + self.tune / 200 * 8192)
        channel = 9 if self.is_drums else 0
        first = [(0, -4, bytes([0xB0 | channel, 0, 0])), (0, -3, bytes([0xB0 | channel, 32, self.bank])),
                 (0, -2, bytes([0xC0 | channel, self.program])), (0, -1, bytes([0xE0 | channel, bend & 127, bend >> 7]))]  # fmt: skip
        track, now = b"\0\xff\x51\x03" + (500_000).to_bytes(3, "big"), 0
        for tick, _, data in sorted(first + self.events):
            track += length_of(tick - now) + data
            now = tick
        track += length_of(max(1, round(SECONDS * 1000) - now)) + b"\xff\x2f\0"
        return b"MThd" + struct.pack(">IHHH", 6, 0, 1, 500) + b"MTrk" + struct.pack(">I", len(track)) + track


class Brass:
    """A brass player whose every note is a recording of that very note, from its first breath to its end."""

    def __init__(self, name, folder, pan, level, far, late=0.0, tune=0.0, bright=1000, other=0, seed=0):
        self.name, self.folder, self.pan, self.level, self.far = name, folder, pan, level, far
        self.late, self.tune, self.bright = late, tune, bright
        #: Half steps to the note whose recording is used, so two players in unison don't share one.
        self.other = other
        self.pick = random.Random(f"{name}{seed}")
        self.notes = []

    def hold(self, notes, key, voices=None):
        for beat, names, beats, hard, shape in notes:
            names = names.split()[::-1]
            mine = names if voices is None else [names[min(voice, len(names) - 1)] for voice in voices]
            start = LEAD + beat * 60 / BPM + self.late + self.pick.gauss(0, 0.006)
            length = beats * 60 / BPM + self.pick.gauss(0, 0.012)
            for name in dict.fromkeys(mine):
                self.notes.append((start, pitch(name) + key, length, hard * self.pick.uniform(0.95, 1.02), shape))

    def play(self):
        out = np.zeros(int(SECONDS * RATE))
        for start, note, length, hard, shape in self.notes:
            takes = recordings(self.folder)["ff" if hard > 0.7 else "mf"]
            nearest = min(takes, key=lambda n: (abs(n - note - self.other), n))
            sound, onset = take(takes[nearest])
            # Moves the recording to the note by playing it a little faster or slower.
            speed = 2 ** ((note - nearest + (self.tune + self.pick.gauss(0, 2)) / 100) / 12)
            before, after = 0.09, 0.06 if shape == "short" else 0.11
            t = np.arange(int((before + length + after) * RATE)) / RATE - before
            sound = np.interp(onset + t * speed * RATE, np.arange(len(sound)), sound, 0, 0)
            strong = np.array([SHAPES[shape](min(length, max(0, x)), length) for x in t[::441]]) * hard
            strong = np.interp(t, t[::441], strong)
            low = sosfilt(butter(1, self.bright, "low", fs=RATE, output="sos"), sound)
            sound = (low + (sound - low) * (0.45 + 0.6 * strong)) * strong**1.4
            sound *= np.clip((length + after - t) / after, 0, 1) ** 1.6
            first = int((start - before) * RATE)
            out[first : first + len(sound)] += sound[: len(out) - first]
        return out


@functools.cache
def recordings(folder):
    """Where each note's recording is, by how loud it is and its pitch."""
    found = {"mf": {}, "ff": {}}
    for path in sorted(glob.glob(os.path.join(TINYSOL, "Brass", folder, "ordinario", "*.wav"))):
        _, _, name, loud, *_ = os.path.basename(path).split("-")
        if loud in found:
            found[loud].setdefault(pitch(name), path)
    assert found["ff"], f"No {folder} recordings in {TINYSOL}"
    return found


@functools.cache
def take(path):
    """A recording at a common loudness, and where in it the note begins to speak."""
    _, sound = wavfile.read(path)
    sound = sosfilt(butter(2, 45, "high", fs=RATE, output="sos"), sound / 32768)
    level = np.sqrt(np.convolve(sound**2, np.ones(441) / 441, "same"))
    steady = np.percentile(level[: 3 * RATE], 75)
    return sound / steady * 0.1, int(np.argmax(level > steady * 0.45))


def length_of(value):
    out = [value & 127]
    while value := value >> 7:
        out.append(value & 127 | 128)
    return bytes(out[::-1])


def orchestra(key):
    players = []

    def seat(*args, **rest):
        players.append(Player(*args, seed=len(players), **rest))
        return players[-1]

    # Brass at the back. Each player of a section has one note of the chord, and is never quite with the
    # others, which is most of what makes a section sound like people.
    def blow(*args, **rest):
        players.append(Brass(*args, seed=len(players), **rest))
        return players[-1]

    for i in range(6):
        late, tune = [(0, 0), (0.009, -3), (0.013, 3), (0.017, 5), (0.006, -5), (0.02, 2)][i]
        loud = 0.7 if i < 3 else 0.42
        trumpet = blow("trumpet", "Trumpet_C", 0.12 + 0.06 * i, loud, 0.42, late, tune, 1800, [0, 0, 0, -1, 1, -1][i])
        trumpet.hold(TRUMPETS, key, [i % 3])
    for i in range(6):
        late, tune = [(0.004, -2), (0.014, 4), (0.02, -4), (0.01, 5), (0.022, -6), (0.008, 3)][i]
        horn = blow("horn", "Horn", -0.55 + 0.06 * i, 0.36, 0.7, late, tune, 900, [0, 0, 0, -1, 1, -1][i])
        horn.hold(HORN_CALL if i in (0, 3) else HORN_CALL[-1:], key, [0])
        horn.hold(HORNS, key, [i % 3])
    for i, (late, tune) in enumerate([(0.006, -3), (0.015, 2), (0.02, 4)]):
        blow("trombone", "Trombone", 0.42 + 0.08 * i, 0.42, 0.52, late, tune, 1000).hold(TROMBONES, key, [i])
    blow("tuba", "Bass_Tuba", 0.6, 0.85, 0.55, 0.01, 0, 600).hold(TUBA, key)

    # Strings in front.
    seat("violins", STRINGS["violins"], 48, -0.55, 1.05, 0.4).hold(VIOLINS, key)
    seat("seconds", STRINGS["seconds"], 48, -0.25, 0.9, 0.45, 0.012, 4).hold(VIOLINS, key)
    seat("violins run", STRINGS["violins"], 48, -0.5, 1.5, 0.4).run(RUNS, key)
    seat("seconds run", STRINGS["seconds"], 48, -0.2, 1.2, 0.45, 0.01, -4).run(RUNS, key)
    seat("violins tremolo", STRINGS["violins"], 44, -0.5, 0.75, 0.5).hold(SHIMMER, key)
    seat("seconds tremolo", STRINGS["seconds"], 44, -0.2, 0.6, 0.5, 0.01, 5).hold(SHIMMER, key)
    seat("violas", STRINGS["violas"], 48, 0.15, 0.68, 0.45).hold(VIOLAS, key)
    seat("cellos", STRINGS["cellos"], 48, 0.4, 0.72, 0.4).hold(CELLOS, key)
    seat("basses", STRINGS["basses"], 48, 0.55, 1.0, 0.4).hold(BASSES, key)

    # Woodwinds double the runs.
    seat("flute", WOODWINDS, 73, -0.1, 0.9, 0.55, 0.004).run(RUNS, key)
    seat("piccolo", WOODWINDS, 72, -0.05, 0.4, 0.55, 0.008).run(RUNS[1:], key, 12)
    seat("clarinet", WOODWINDS, 71, 0.08, 0.7, 0.55, 0.006, 3).run(RUNS, key)

    harp = seat("harp", 0, 46, -0.7, 0.6, 0.5)
    scale = [n for n in range(50, 91) if (n - 2) % 12 in (0, 2, 4, 5, 7, 9, 11)]
    for i, note in enumerate(scale):
        harp.strike(harp.at(-1.25 + 1.25 * (i / len(scale)) ** 0.92), note + key, 1.6, 0.35 + 0.4 * i / len(scale))
    for name, program, notes, pan, level in [("bells", 9, BELLS, -0.35, 0.5), ("chimes", 14, CHIMES, -0.6, 0.7)]:
        bells = seat(name, 0, program, pan, level, 0.7)
        for beat, names, beats, hard in notes:
            for note in names.split():
                bells.strike(bells.at(beat), pitch(note) + key, beats, hard)

    timpani = seat("timpani", 0, 47, -0.15, 0.85, 0.55)
    for beat, note, beats, hard in TIMPANI:
        timpani.strike(timpani.at(beat), pitch(note) + key, beats, hard)
    for first, last, note, soft, loud in TIMPANI_ROLLS:
        roll(timpani, first, last, pitch(note) + key + (12 if note == "A1" else 0), soft, loud, 13.5)
    cymbals = seat("cymbals", 0, 48, 0.1, 0.6, 0.65, is_drums=True)
    for first, last, soft, loud in CYMBAL_ROLLS:
        roll(cymbals, first, last, 57, soft, loud, 15)
    drum = seat("bass drum", 0, 48, -0.05, 0.8, 0.6, is_drums=True)
    crash = seat("crash", 0, 48, 0.1, 0.9, 0.5, is_drums=True)
    for beat, hard in CRASHES:
        drum.strike(drum.at(beat), 35, 1, hard)
        for plate in (49, 57, 59):
            crash.strike(crash.at(beat), plate, 4, hard)
    return players


def roll(player, first, last, note, soft, loud, rate):
    """Two sticks, one a little heavier than the other."""
    seconds = (last - first) * 60 / BPM
    count = int(seconds * rate)
    for i in range(count):
        t = i / count
        hard = (soft + (loud - soft) * t**1.6) * (1 if i % 2 else 0.88) * player.pick.uniform(0.92, 1.05)
        player.strike(player.at(first) + t * seconds + player.pick.gauss(0, 0.004), note, 0.5, hard)


# ---------- the hall ----------
def hall(seconds=3.2):
    """What a clap sounds like in a concert hall: a few clear echoes, then a wash that loses its highs first."""
    pick = np.random.default_rng(7)
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    wash = np.zeros((n, 2))
    for low, high, lasts in [(60, 250, 2.3), (250, 1000, 2.2), (1000, 3000, 1.8), (3000, 7000, 1.2), (7000, 14000, 0.7)]:
        band = sosfilt(butter(2, (low, high), "band", fs=RATE, output="sos"), pick.standard_normal((n, 2)), axis=0)
        wash += band * np.exp(-6.9 * t / lasts)[:, None]
    wash *= np.clip((t - 0.024) / 0.05, 0, 1)[:, None] ** 0.7
    wash /= np.sqrt((wash**2).sum(0).mean())
    early = np.zeros((n, 2))
    for _ in range(26):
        at = pick.uniform(0.012, 0.085)
        early[int(at * RATE), pick.integers(2)] += pick.choice((-1, 1)) * 0.3 * np.exp(-at / 0.05)
    early = sosfilt(butter(1, 5000, "low", fs=RATE, output="sos"), early, axis=0)
    return wash * 0.9 + early


def play(job):
    folder, i, player = job
    if isinstance(player, Brass):
        sound = player.play()
        return player.name, seated(np.stack([sound, sound], 1), player)
    score, sound = (os.path.join(folder, f"{i}.{kind}") for kind in ("mid", "wav"))
    with open(score, "wb") as file:
        file.write(player.file())
    subprocess.run(
        ["fluidsynth", "-ni", "-R0", "-C0", "-r", str(RATE), "-g", "0.5", "-O", "float", "-o", "synth.midi-bank-select=mma",
         "-o", "synth.polyphony=512", "-F", sound, LIBRARY, score], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)  # fmt: skip
    _, dry = wavfile.read(sound)
    out = np.zeros((int(SECONDS * RATE), 2), np.float64)
    dry = dry[: len(out)]
    out[: len(dry)] = dry
    t = np.arange(len(out)) / RATE
    if player.name == "crash":
        # The library's cymbals are damped early, so let them ring.
        since = np.min([np.where(t >= player.at(beat), t - player.at(beat), 9) for beat, _ in CRASHES], 0)
        out *= 10 ** (np.minimum(since, 2.2) * 12 / 20 * (since < 9))[:, None]
    return player.name, seated(out, player)


def seated(sound, player):
    """Puts a player in their seat: quieter on the far side, and a little later there."""
    middle, side = sound.mean(1), (sound[:, 0] - sound[:, 1]) * 0.35
    angle = (player.pan + 1) * np.pi / 4
    behind = int(abs(player.pan) * 0.0005 * RATE)
    left, right = (np.roll(middle, behind if is_far else 0) for is_far in (player.pan > 0, player.pan < 0))
    return np.stack([(left + side) * np.cos(angle), (right - side) * np.sin(angle)], 1) * player.level * 1.41


def shelf(x, frequency, gain, kind):
    part = sosfilt(butter(1, frequency, kind, fs=RATE, output="sos"), x, axis=0)
    return x + part * (10 ** (gain / 20) - 1)


def limit(x, ceiling):
    """Turns loud moments down smoothly, looking a little ahead."""
    peak = np.abs(x).max(1)
    ahead = int(0.004 * RATE)
    blocks = np.lib.stride_tricks.sliding_window_view(np.pad(peak, (0, ahead - 1)), ahead).max(1)
    wanted = np.minimum(1, ceiling / np.maximum(blocks, 1e-9))
    gain, now, back = np.empty_like(wanted), 1.0, 1 / (0.16 * RATE)
    for i, target in enumerate(wanted):
        now = target if target < now else now + (target - now) * back
        gain[i] = now
    smoother = np.hanning(ahead + 2)[1:-1]
    gain = np.convolve(np.pad(gain, (ahead - 1, 0), mode="edge"), smoother / smoother.sum(), "valid")
    return x * gain[:, None]


def record(key, pool, folder, solo=None):
    players = [p for p in orchestra(key) if solo is None or p.name in solo]
    dry, wet = np.zeros((2, int(SECONDS * RATE), 2))
    for player, (_, sound) in zip(players, pool.imap(play, [(folder, i, p) for i, p in enumerate(players)])):
        dry += sound * (1 - 0.45 * player.far)
        wet += sound * player.far
    room = hall()
    wet = np.stack([fftconvolve(wet[:, side], room[:, side])[: len(wet)] for side in (0, 1)], 1)
    mix = dry + wet * 0.62
    mix = sosfilt(butter(2, 28, "high", fs=RATE, output="sos"), mix, axis=0)
    mix = shelf(shelf(mix, 160, 1.5, "low"), 6500, 1.5, "high")
    return mix


def master(mix):
    body = mix[int((LEAD - 0.1) * RATE) : int((LEAD + 9) * RATE)]
    mix = mix * (0.17 / np.sqrt((body**2).mean()))
    t = np.arange(len(mix)) / RATE
    # The quiet start has to be heard over the sea, on a phone.
    mix = mix * (1.75 - 0.75 * np.clip((t - LEAD + 1.7) / 1.6, 0, 1))[:, None]
    mix = limit(mix, 0.8)
    return mix * (np.clip(t / 0.05, 0, 1) * np.clip((SECONDS - t) / 2.5, 0, 1) ** 1.5)[:, None]


def save(sound, path):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "2", "-i", "-", "-c:a", "libmp3lame", "-b:a", "160k",
         "-map_metadata", "-1", "-metadata", f"comment={CREDIT}", path], input=sound.astype(np.float32).tobytes(), check=True)  # fmt: skip


def main():
    folder = sys.argv[1]
    os.makedirs(folder, exist_ok=True)
    with Pool() as pool, tempfile.TemporaryDirectory() as scratch:
        for name, key in KEYS.items():
            save(master(record(key, pool, scratch)), os.path.join(folder, f"{name}.mp3"))


if __name__ == "__main__":
    main()
