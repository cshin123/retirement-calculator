import { FANFARE, pitch, TUNES } from './tunes.js';

// Every sound is made in the browser, so there's nothing to download. Making a note takes several
// sound generators, which is a lot for a phone that's also drawing the island, and the sound breaks
// up when it falls behind. So each different note is recorded once, off to the side, and played
// back from then on.

/** `out` is a live or an offline audio context, so the same music can be heard or measured. */
export function createMusic(out) {
  const rate = out.sampleRate;
  const gain = (value, to) => {
    const g = out.createGain();
    g.gain.value = value;
    if (to) g.connect(to);
    return g;
  };
  const filter = (type, frequency, to) => {
    const f = out.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.connect(to);
    return f;
  };
  const buffer = (seconds, channels, fill) => {
    const b = out.createBuffer(channels, Math.ceil(seconds * rate), rate);
    for (let c = 0; c < channels; c++) fill(b.getChannelData(c), c);
    return b;
  };

  // Everything runs through one tone control, which a storm turns down, and a limiter.
  const limit = out.createDynamicsCompressor();
  limit.threshold.value = -12;
  limit.ratio.value = 8;
  // The limiter lets the start of a loud note through, so this leaves room above it.
  limit.connect(gain(0.86, out.destination));
  const master = gain(0, limit),
    tone = filter('lowpass', 9000, master);
  const room = out.createConvolver();
  room.buffer = buffer(2.4, 2, (d) => {
    let low = 0;
    for (let i = 0; i < d.length; i++) {
      low += (Math.random() * 2 - 1 - low) * 0.35;
      d[i] = low * (1 - i / d.length) ** 2.6;
    }
  });
  const roomIn = gain(0.32, room);
  room.connect(tone);
  const echo = out.createDelay(2),
    echoBack = gain(0.3, echo);
  echo.connect(echoBack);
  echo.connect(gain(0.28, tone));
  echo.connect(roomIn);
  /** Where instruments plug in: straight out, plus a share to the room and the echo. */
  const bus = (level, toRoom, toEcho) => {
    const b = gain(level, tone);
    if (toRoom) b.connect(gain(toRoom, roomIn));
    if (toEcho) b.connect(gain(toEcho, echo));
    return b;
  };
  let tune = null,
    bar = 0,
    nextBar = 0,
    timer = 0,
    band = null,
    fanfare = null,
    drone = null,
    isAtGate = false,
    voice = null;

  // The sea: soft noise that swells and falls on two slow, unmatched cycles.
  const noise = buffer(6, 2, (d) => {
    let a = 0;
    for (let i = 0; i < d.length; i++) {
      a = a * 0.97 + (Math.random() * 2 - 1) * 0.12;
      d[i] = a;
    }
    const n = Math.floor(rate / 4);
    for (let i = 0; i < n; i++) {
      const u = i / n,
        end = d.length - n + i;
      d[end] = d[end] * (1 - u) + d[i] * u;
    }
  });
  const seaLevel = gain(0, master),
    seaTone = filter('lowpass', 900, seaLevel),
    swell = gain(0.55, seaTone);
  const sea = out.createBufferSource();
  sea.buffer = noise;
  sea.loop = true;
  sea.loopStart = 0.25;
  sea.connect(swell);
  sea.start();
  for (const [seconds, depth] of [
    [9, 0.28],
    [14.3, 0.17],
  ]) {
    const lfo = out.createOscillator();
    lfo.frequency.value = 1 / seconds;
    lfo.connect(gain(depth, swell.gain));
    lfo.start();
  }
  const rainLevel = gain(0, master),
    rain = out.createBufferSource();
  rain.buffer = buffer(3, 2, (d) => {
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  });
  rain.loop = true;
  rain.connect(filter('highpass', 2500, rainLevel));
  rain.start();

  /** Recorded notes, by what they sound like, or null while one waits to be recorded. */
  const recorded = new Map();
  const toRecord = [];
  /** The recordings that only the fanfare uses. */
  let fanfareOnly = [];
  let isRecording = false,
    isRehearsing = false;

  async function recordAll() {
    if (isRecording) return;
    isRecording = true;
    while (toRecord.length) {
      const { key, seconds, build } = toRecord.shift();
      try {
        const studio = new OfflineAudioContext(1, Math.ceil(seconds * rate), rate);
        build(studio, 0, studio.destination);
        const recording = await studio.startRendering();
        if (recorded.has(key)) recorded.set(key, recording);
      } catch {
        // It stays null, and that note keeps being made live.
      }
    }
    isRecording = false;
  }

  /**
   * Plays a sound from its recording, or makes it live until there is one.
   *
   * @param {string} key The same for two sounds only if they'd be the same but for how loud.
   * @param {number} seconds From its start until it's silent.
   * @param {(on: BaseAudioContext, at: number, to: AudioNode) => void} build
   */
  function sound(key, seconds, at, level, to, build) {
    if (!recorded.has(key)) {
      recorded.set(key, null);
      toRecord.push({ key, seconds, build });
      recordAll();
    }
    if (isRehearsing) return;
    const body = gain(level, to);
    const recording = recorded.get(key);
    if (!recording) {
      build(out, at, body);
      return;
    }
    const s = out.createBufferSource();
    s.buffer = recording;
    s.connect(body);
    s.start(at);
    s.onended = () => body.disconnect();
  }

  /**
   * One note, or several struck together: oscillators [type, frequency ratio, level, seconds to
   * fade] under one attack.
   */
  function shapeNote(on, frequencies, at, length, to, parts, attack, release) {
    const body = on.createGain(),
      held = Math.max(at + attack, at + length),
      end = held + release;
    body.connect(to);
    body.gain.setValueAtTime(0, at);
    body.gain.linearRampToValueAtTime(1, at + attack);
    body.gain.setValueAtTime(1, held);
    body.gain.linearRampToValueAtTime(0, end);
    let left = parts.length * frequencies.length;
    for (const frequency of frequencies)
      for (const [type, ratio, share, fade] of parts) {
        const o = on.createOscillator(),
          g = on.createGain();
        g.gain.value = share;
        g.connect(body);
        o.type = type;
        o.frequency.value = frequency * ratio;
        if (fade) {
          g.gain.setValueAtTime(share, at);
          g.gain.setTargetAtTime(0, at, fade);
        }
        o.connect(g);
        o.start(at);
        o.stop(end);
        o.onended = () => {
          g.disconnect();
          if (!--left) body.disconnect();
        };
      }
  }
  const lengthOf = (length, attack, release) => Math.max(attack, length) + release;
  function note(frequency, at, length, level, to, parts, attack = 0.006, release = 0.3) {
    const frequencies = [frequency].flat();
    const key = [frequencies.map((f) => f.toFixed(2)), length.toFixed(3), attack, release, parts];
    const seconds = lengthOf(length, attack, release);
    sound(key.join('|'), seconds, at, level, to, (on, when, where) =>
      shapeNote(on, frequencies, when, length, where, parts, attack, release),
    );
  }
  const KEYS = [
    ['sine', 1, 0.8, 1.1],
    ['sine', 2, 0.16, 0.5],
    ['sine', 7, 0.035, 0.09],
  ];
  const MARIMBA = [
    ['sine', 1, 0.9, 0.24],
    ['sine', 3.98, 0.2, 0.06],
    ['sine', 9.9, 0.05, 0.02],
  ];
  const PAD = [
    ['triangle', 0.9975, 0.5],
    ['triangle', 1.0025, 0.5],
    ['sine', 2, 0.12],
  ];
  const BASS = [
    ['sine', 1, 0.85, 1.4],
    ['triangle', 1, 0.35, 0.7],
  ];

  const BRASS = [
    ['sawtooth', 0.997, 0.4],
    ['sawtooth', 1.003, 0.4],
    ['triangle', 1, 0.3],
  ];
  const DRUM = [
    ['sine', 1, 0.9, 0.35],
    ['sine', 1.5, 0.3, 0.2],
  ];

  // Plucked strings: a burst of noise going round a loop as long as one wave.
  const strings = new Map();
  function pluck(frequency, at, level, to) {
    if (!strings.has(frequency))
      strings.set(
        frequency,
        buffer(1.3, 1, (d) => {
          const n = rate / frequency,
            whole = Math.floor(n - 0.5),
            part = n - 0.5 - whole;
          let low = 0;
          for (let i = 0; i < whole; i++) {
            low += (Math.random() * 2 - 1 - low) * 0.5;
            d[i] = low;
          }
          for (let i = whole; i < d.length; i++) {
            const back = (k) => (i - k >= 0 ? d[i - k] : 0);
            d[i] =
              0.996 *
              (0.5 * (back(whole) * (1 - part) + back(whole + 1) * part) +
                0.5 * (back(whole + 1) * (1 - part) + back(whole + 2) * part));
          }
          for (let i = 0; i < d.length; i++) d[i] *= Math.min(1, i / 40) * (1 - i / d.length);
        }),
      );
    if (isRehearsing) return;
    const s = out.createBufferSource(),
      g = gain(level, to);
    s.buffer = strings.get(frequency);
    s.connect(g);
    s.start(at);
    s.onended = () => g.disconnect();
  }
  function brush(at, level, length, to) {
    if (isRehearsing) return;
    const s = out.createBufferSource(),
      g = gain(0, to);
    s.buffer = rain.buffer;
    g.gain.setValueAtTime(level, at);
    g.gain.setTargetAtTime(0, at, length);
    s.connect(g);
    s.start(at, (at * 0.37) % 2, length * 6);
    s.onended = () => g.disconnect();
  }
  function thump(at, level, to) {
    if (isRehearsing) return;
    const o = out.createOscillator(),
      g = gain(0, to);
    o.frequency.setValueAtTime(110, at);
    o.frequency.exponentialRampToValueAtTime(48, at + 0.09);
    g.gain.setValueAtTime(level, at);
    g.gain.setTargetAtTime(0, at + 0.02, 0.07);
    o.connect(g);
    o.start(at);
    o.stop(at + 0.5);
    o.onended = () => g.disconnect();
  }

  /** A brass section on one note: it opens up bright, then mellows. */
  function brass(frequency, at, length, level, to) {
    const attack = 0.035,
      release = Math.min(0.5, 0.12 + length * 0.2);
    const key = `brass|${frequency.toFixed(2)}|${length.toFixed(3)}`;
    sound(key, lengthOf(length, attack, release), at, level, to, (on, when, where) => {
      const bell = on.createBiquadFilter();
      bell.type = 'lowpass';
      bell.Q.value = 0.8;
      bell.frequency.setValueAtTime(frequency * 1.2, when);
      bell.frequency.linearRampToValueAtTime(Math.min(7000, frequency * 6), when + 0.07);
      bell.frequency.setTargetAtTime(Math.min(4500, frequency * 3.2), when + 0.09, 0.25);
      bell.connect(where);
      shapeNote(on, [frequency], when, length, bell, BRASS, attack, release);
    });
  }
  function drum(at, level, to) {
    note(pitch('D2'), at, 0.9, level, to, DRUM, 0.004, 0.4);
    thump(at, level * 0.8, to);
  }
  /** Air rushing up to a crash, then ringing out. */
  function cymbal(at, level, to) {
    const s = out.createBufferSource(),
      g = gain(0, to);
    s.buffer = rain.buffer;
    s.loop = true;
    g.gain.setValueAtTime(0.0001, at - 0.55);
    g.gain.exponentialRampToValueAtTime(level, at);
    g.gain.setTargetAtTime(0, at + 0.02, 0.6);
    s.connect(filter('highpass', 4200, g));
    s.start(at - 0.55);
    s.stop(at + 4);
    s.onended = () => g.disconnect();
  }

  function playBar(t, number, at) {
    if (!t.chords.length) return;
    const beat = 60 / t.bpm,
      i = number % t.chords.length,
      pass = Math.floor(number / t.chords.length);
    const [low, ...upper] = t.chords[i].split(' ').map(pitch);
    // The tune opens with chords alone, then rests its melody every fourth time round.
    const sings = pass % 4 !== 0 || (pass > 0 && i >= 4);
    if (t === TUNES.morning) {
      for (const b of [0, 1.5, 2.5])
        note(low, at + b * beat, 0.35 * beat, b ? 0.2 : 0.28, band.low, BASS, 0.01, 0.15);
      [0, 1, 1.5, 2.5, 3, 3.5].forEach((b, k) =>
        upper.forEach((f, s) =>
          pluck(f, at + b * beat + (k % 2 ? 2 - s : s) * 0.013, k % 3 ? 0.1 : 0.15, band.strings),
        ),
      );
      for (let k = 0; k < 8; k++)
        brush(at + (k / 2) * beat, k % 2 ? 0.05 : 0.022, 0.025, band.beat);
    } else {
      note(low, at, 3.4 * beat, 0.3, band.low, BASS, 0.03, 0.5);
      note(upper, at, 3.7 * beat, 0.05, band.pad, PAD, 1.1, 1.6);
      if (t === TUNES.sunset)
        [0, 1, 2, 1, 0, 1, 2, 1].forEach((k, s) =>
          note(
            upper[k] * (s === 4 ? 2 : 1),
            at + (s / 2) * beat,
            0.4 * beat,
            s % 2 ? 0.05 : 0.075,
            band.keys,
            KEYS,
          ),
        );
      else {
        for (const b of [0, 2.5])
          upper.forEach((f, s) =>
            note(f, at + b * beat + s * 0.014, 1.2 * beat, b ? 0.05 : 0.085, band.keys, KEYS),
          );
        if (pass > 0 || i >= 4) {
          for (const b of i % 2 ? [0, 1.75, 2.5] : [0, 2.5]) thump(at + b * beat, 0.3, band.beat);
          for (const b of [1, 3]) brush(at + b * beat, 0.075, 0.05, band.beat);
          for (let k = 0; k < 8; k++)
            brush(at + (k / 2 + (k % 2 ? 0.08 : 0)) * beat, 0.018, 0.015, band.beat);
        }
      }
    }
    if (sings)
      for (const [b, name, beats] of t.melody[i])
        note(
          pitch(name),
          at + b * beat,
          beats * beat * 0.9,
          t.sound === 'marimba' ? 0.3 : 0.17,
          band.lead,
          t.sound === 'marimba' ? MARIMBA : KEYS,
        );
  }
  /** Goes through a tune without a sound, so that all its notes are recorded ahead of time. */
  function rehearse(t) {
    if (!t) return;
    const seats = band;
    band = {};
    isRehearsing = true;
    for (let i = 0; i < t.chords.length * 2; i++) playBar(t, i, 0);
    isRehearsing = false;
    band = seats;
  }
  /** Lines up whole bars a little ahead of time, so a busy page can't make the music stumble. */
  function schedule(until) {
    if (!band) return;
    const length = (4 * 60) / tune.bpm;
    if (nextBar < out.currentTime - 0.05) nextBar = out.currentTime + 0.1;
    while (nextBar < until) {
      playBar(tune, bar++, nextBar);
      nextBar += length;
    }
  }
  const slide = (param, value, seconds) => {
    const now = out.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value, now, seconds);
  };

  /** Fades out whatever is playing. */
  function stopBand() {
    const old = band;
    if (!old) return;
    for (const b of Object.values(old)) slide(b.gain, 0, 0.25);
    setTimeout(() => Object.values(old).forEach((b) => b.disconnect()), 6000);
    band = null;
  }
  /** A note of the fanfare, moved to the tune's key. */
  const inKey = (name) => pitch(name) * 2 ** ((tune.key ?? 0) / 12);

  /** The sea and a few low notes, for outside the gate. */
  function startDrone() {
    const level = bus(0, 0.7);
    slide(level.gain, 0.55, 1.2);
    slide(seaLevel.gain, 0.5, 1);
    const waves = FANFARE.drone.split(' ').map((name) => {
      const wave = out.createOscillator();
      wave.type = 'triangle';
      wave.frequency.value = inKey(name);
      wave.connect(gain(0.1, level));
      wave.start();
      return wave;
    });
    waves[0].onended = () => level.disconnect();
    drone = { level, waves };
  }
  /** Fades it out over about 3 seconds, from `at`. */
  function stopDrone(at = out.currentTime) {
    if (!drone) return;
    drone.level.gain.setTargetAtTime(0, at, 0.7);
    for (const wave of drone.waves) wave.stop(at + 3.5);
    drone = null;
  }
  function stopFanfare(seconds) {
    if (!fanfare) return;
    const hall = fanfare;
    slide(hall.gain, 0, seconds);
    setTimeout(() => hall.disconnect(), 8000);
    fanfare = null;
  }
  function playFanfareNotes(now, first, hall) {
    const beat = 60 / FANFARE.bpm;
    const play = (notes, playNote) => {
      for (const [at, names, beats] of notes)
        for (const name of names.split(' '))
          playNote(inKey(name), Math.max(now, first + at * beat), beats * beat);
    };
    play(FANFARE.leadIn, (f, at, length) => note(f, at, length, 0.075, hall, PAD, length, 0.5));
    play(FANFARE.strings, (f, at, length) => note(f, at, length, 0.07, hall, PAD, 0.3, 2.6));
    play(FANFARE.trumpets, (f, at, length) => brass(f, at, length * 0.92, 0.17, hall));
    play(FANFARE.horns, (f, at, length) => brass(f, at, length * 0.92, 0.12, hall));
  }
  /** Air that rises until the first big chord, then falls away. */
  function rushOfAir(at, peak, to) {
    const air = out.createBufferSource();
    const level = gain(0, to);
    const muffle = filter('lowpass', 140, level);
    const end = peak + 2.5;
    muffle.frequency.setValueAtTime(140, at);
    muffle.frequency.exponentialRampToValueAtTime(1100, peak);
    muffle.frequency.exponentialRampToValueAtTime(200, end);
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(0.5, peak);
    level.gain.linearRampToValueAtTime(0, end);
    air.buffer = noise;
    air.loop = true;
    air.connect(muffle);
    air.start(at);
    air.stop(end);
  }
  /** Lets the tune ease in from `at`, rather than starting at full strength. */
  function easeBandIn(at) {
    for (const { gain: level } of Object.values(band)) {
      const full = level.value;
      level.setValueAtTime(full * 0.5, out.currentTime);
      level.setValueAtTime(full * 0.5, at);
      level.linearRampToValueAtTime(full, at + 6);
    }
  }

  function startBand(at) {
    band = {
      low: bus(0.9),
      pad: bus(0.9, 0.7),
      keys: bus(1, 0.6, 0.35),
      strings: bus(0.7, 0.35),
      lead: bus(1, 0.7, 0.8),
      beat: bus(1, 0.15),
    };
    bar = 0;
    nextBar = at;
    schedule(out.currentTime + 2.5);
  }

  return {
    schedule,
    /** Records a tune's notes before they're needed, and the fanfare's if that's coming first. */
    prepare(id, { withFanfare = false } = {}) {
      const t = TUNES[id];
      if (!t) return;
      rehearse(t);
      if (withFanfare) {
        const now = tune,
          shared = new Set(recorded.keys());
        tune = t;
        isRehearsing = true;
        playFanfareNotes(0, 0, null);
        isRehearsing = false;
        tune = now;
        fanfareOnly = [...recorded.keys()].filter((key) => !shared.has(key));
      }
    },
    /** True once every note asked for so far has been recorded. */
    get isPrepared() {
      return !isRecording && !toRecord.length;
    },
    get playing() {
      return Object.keys(TUNES).find((k) => TUNES[k] === tune) ?? '';
    },
    play(id) {
      clearInterval(timer);
      stopBand();
      stopDrone();
      tune = TUNES[id] ?? null;
      if (!tune) {
        slide(master.gain, 0, 0.3);
        return;
      }
      echo.delayTime.value = (0.75 * 60) / tune.bpm;
      slide(master.gain, 1.1, 0.4);
      rehearse(tune);
      if (isAtGate) startDrone();
      else {
        slide(seaLevel.gain, tune.waves, 0.8);
        startBand(out.currentTime + 0.15);
      }
      if (
        out.resume &&
        out.state !== undefined &&
        !(typeof OfflineAudioContext !== 'undefined' && out instanceof OfflineAudioContext)
      )
        timer = setInterval(() => schedule(out.currentTime + 2.5), 400);
    },
    /** Holds the tune back until the fanfare, and leaves the sea and a low hum. */
    waitAtGate() {
      isAtGate = true;
      if (!tune || drone) return;
      stopFanfare(0.8);
      stopBand();
      startDrone();
    },
    /**
     * Strings, a drum roll and rushing air build up to a brass fanfare, and the tune comes in
     * under its last chord.
     *
     * @param {number} leadIn Seconds until the first big chord.
     */
    playFanfare(leadIn) {
      isAtGate = false;
      if (!tune) return;
      const now = out.currentTime + 0.05,
        beat = 60 / FANFARE.bpm,
        first = out.currentTime + leadIn,
        end = first + FANFARE.beats * beat;
      const hall = bus(0.76, 0.7);
      fanfare = hall;
      playFanfareNotes(now, first, hall);
      // It's only played once, and its recordings are large.
      for (const key of fanfareOnly) recorded.delete(key);
      fanfareOnly = [];
      for (const [at, level] of FANFARE.drums)
        if (first + at * beat > now) drum(first + at * beat, level * 0.6, hall);
      for (const [at, level] of FANFARE.cymbals) cymbal(first + at * beat, level, hall);
      rushOfAir(now, first, hall);
      stopDrone(first);
      seaLevel.gain.setTargetAtTime(tune.waves, first, 2.5);
      stopBand();
      startBand(end);
      easeBandIn(end);
    },
    /** Cuts the fanfare short and goes straight to the tune. */
    stopFanfare() {
      isAtGate = false;
      if (!tune || !(fanfare || drone)) return;
      stopFanfare(0.15);
      stopDrone();
      stopBand();
      slide(seaLevel.gain, tune.waves, 0.8);
      startBand(out.currentTime + 0.5);
    },
    /** Plays a recorded voice, with the music turned down under it. */
    say(recording) {
      if (!tune) return;
      voice?.stop();
      const line = out.createBufferSource();
      const level = gain(1.08, limit);
      level.connect(gain(0.12, roomIn));
      line.buffer = recording;
      line.connect(level);
      voice = line;
      slide(master.gain, 0.42, 0.18);
      line.start(out.currentTime + 0.25);
      line.onended = () => {
        level.disconnect();
        if (voice !== line) return;
        voice = null;
        if (tune) slide(master.gain, 1.1, 0.7);
      };
    },
    stopVoice() {
      voice?.stop();
    },
    /** A storm muffles the music and brings rain. */
    storm(isOn) {
      slide(tone.frequency, isOn ? 1100 : 9000, 0.9);
      slide(rainLevel.gain, isOn ? 0.028 : 0, 0.9);
      slide(seaTone.frequency, isOn ? 1700 : 900, 0.9);
    },
  };
}
