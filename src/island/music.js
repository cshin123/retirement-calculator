import { FANFARE, pitch, TUNES } from './tunes.js';

// Every sound is made in the browser, so there's nothing to download.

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
  limit.connect(out.destination);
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
    fanfare = null;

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

  /** One note: oscillators [type, frequency ratio, level, seconds to fade] under one attack. */
  function note(frequency, at, length, level, to, parts, attack = 0.006, release = 0.3) {
    const body = gain(0, to);
    body.gain.setValueAtTime(0, at);
    body.gain.linearRampToValueAtTime(level, at + attack);
    body.gain.setValueAtTime(level, Math.max(at + attack, at + length));
    body.gain.linearRampToValueAtTime(0, Math.max(at + attack, at + length) + release);
    const end = Math.max(at + attack, at + length) + release;
    let left = parts.length;
    for (const [type, ratio, share, fade] of parts) {
      const o = out.createOscillator(),
        g = gain(share, body);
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
    const s = out.createBufferSource(),
      g = gain(level, to);
    s.buffer = strings.get(frequency);
    s.connect(g);
    s.start(at);
    s.onended = () => g.disconnect();
  }
  function brush(at, level, length, to) {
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
    const bell = filter('lowpass', frequency, to);
    bell.Q.value = 0.8;
    bell.frequency.setValueAtTime(frequency * 1.2, at);
    bell.frequency.linearRampToValueAtTime(Math.min(7000, frequency * 6), at + 0.07);
    bell.frequency.setTargetAtTime(Math.min(4500, frequency * 3.2), at + 0.09, 0.25);
    note(frequency, at, length, level, bell, BRASS, 0.035, Math.min(0.5, 0.12 + length * 0.2));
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
      for (const f of upper) note(f, at, 3.7 * beat, 0.05, band.pad, PAD, 1.1, 1.6);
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
  /** Lines up whole bars a little ahead of time, so a busy page can't make the music stumble. */
  function schedule(until) {
    if (!tune) return;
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
    get playing() {
      return Object.keys(TUNES).find((k) => TUNES[k] === tune) ?? '';
    },
    play(id) {
      clearInterval(timer);
      stopBand();
      tune = TUNES[id] ?? null;
      if (!tune) {
        slide(master.gain, 0, 0.3);
        return;
      }
      echo.delayTime.value = (0.75 * 60) / tune.bpm;
      slide(seaLevel.gain, tune.waves, 0.8);
      slide(master.gain, 1.1, 0.4);
      startBand(out.currentTime + 0.15);
      if (
        out.resume &&
        out.state !== undefined &&
        !(typeof OfflineAudioContext !== 'undefined' && out instanceof OfflineAudioContext)
      )
        timer = setInterval(() => schedule(out.currentTime + 2.5), 400);
    },
    /** Brass, drums and cymbals. The tune makes way, and starts over once they're done. */
    playFanfare() {
      if (!tune) return;
      const beat = 60 / FANFARE.bpm,
        first = out.currentTime + FANFARE.pickup * beat;
      const hall = bus(0.85, 0.8);
      fanfare = hall;
      const play = (notes, level) => {
        for (const [at, names, beats] of notes)
          for (const name of names.split(' '))
            brass(pitch(name), first + at * beat, beats * beat * 0.92, level, hall);
      };
      stopBand();
      play(FANFARE.trumpets, 0.17);
      play(FANFARE.horns, 0.12);
      for (const [at, level] of FANFARE.drums) drum(first + at * beat, level * 0.6, hall);
      for (const [at, level] of FANFARE.cymbals) cymbal(first + at * beat, level, hall);
      startBand(first + FANFARE.beats * beat);
    },
    /** Cuts the fanfare short and goes straight to the tune. */
    stopFanfare() {
      if (!fanfare) return;
      slide(fanfare.gain, 0, 0.15);
      fanfare = null;
      if (tune && nextBar > out.currentTime + 1) nextBar = out.currentTime + 0.4;
    },
    /** A low chord and a rush of air that build and fall away, for the gate opening. */
    swell() {
      const at = out.currentTime + 0.05;
      const level = bus(0.8, 0.6);
      for (const name of ['D2', 'A2', 'D3']) note(pitch(name), at, 2.4, 0.13, level, PAD, 1.6, 2.4);
      const air = out.createBufferSource();
      const airLevel = gain(0, level);
      const airTone = filter('lowpass', 140, airLevel);
      airTone.frequency.setValueAtTime(140, at);
      airTone.frequency.exponentialRampToValueAtTime(900, at + 2.6);
      airTone.frequency.exponentialRampToValueAtTime(200, at + 5);
      airLevel.gain.setValueAtTime(0, at);
      airLevel.gain.linearRampToValueAtTime(0.5, at + 2.4);
      airLevel.gain.linearRampToValueAtTime(0, at + 5);
      air.buffer = noise;
      air.loop = true;
      air.connect(airTone);
      air.start(at);
      air.stop(at + 5.1);
      air.onended = () => level.disconnect();
    },
    /** Plays a recorded voice, with the music turned down under it. */
    say(recording) {
      if (!tune) return;
      const voice = out.createBufferSource();
      const level = gain(1.15, limit);
      level.connect(gain(0.12, roomIn));
      voice.buffer = recording;
      voice.connect(level);
      slide(master.gain, 0.42, 0.18);
      voice.start(out.currentTime + 0.25);
      voice.onended = () => {
        level.disconnect();
        if (tune) slide(master.gain, 1.1, 0.7);
      };
    },
    /** A storm muffles the music and brings rain. */
    storm(isOn) {
      slide(tone.frequency, isOn ? 1100 : 9000, 0.9);
      slide(rainLevel.gain, isOn ? 0.028 : 0, 0.9);
      slide(seaTone.frequency, isOn ? 1700 : 900, 0.9);
    },
  };
}
