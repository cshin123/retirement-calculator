/* The sounds of the treasure chest: a chime for each tap, and a hum that grows with its glow.
   The third tap has the sounds of the film that starts with it. They're made in the browser, in
   the key the entrance starts in. */

const TUNE_KEY = 'island-tune';
/** Someone who taps once and reads on shouldn't have to listen to it forever. */
const HUM_SECONDS = 9;

const HUM = [146.83, 220, 293.66, 369.99];
/** How loud and how bright the hum is after each tap. */
const AURA = [
  { level: 0.14, brightness: 700 },
  { level: 0.24, brightness: 1_300 },
  { level: 0.36, brightness: 2_400 },
];
const [D5, FS5, A5, B5, D6, FS6, A6] = [587.33, 739.99, 880, 987.77, 1174.66, 1479.98, 1760];
const CHIMES = [
  [D5, A5],
  [D5, FS5, A5, D6],
  [D5, FS5, A5, B5, D6, FS6, A6],
];
/** Seconds into the film: the lid flies open, the page is dragged in, and the light takes over. */
const FILM = { burst: 0.4, pull: [0.6, 2.4], light: [1.6, 2.95] };
const COINS = 22;
/** A small glass bell: [how many times the note, how loud, seconds to fade]. */
const BELL = [
  [1, 1, 0.55],
  [2.76, 0.28, 0.22],
  [5.4, 0.1, 0.09],
];

/** The music button on the 3D page turns off every sound, here too. */
export function isSoundOff(storage) {
  try {
    return storage?.getItem(TUNE_KEY) === '';
  } catch {
    return false;
  }
}

/**
 * @param {BaseAudioContext} out A live or an offline one, so the same sounds can be measured.
 * @returns {{tap: (count: number) => void}} `count` is 1 to 3. The third is the lid opening.
 */
export function createChestSound(out) {
  const gain = (value, to) => {
    const node = out.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  };
  const filter = (type, frequency, to) => {
    const node = out.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.connect(to);
    return node;
  };
  const wave = (type, frequency, to, start, stop) => {
    const node = out.createOscillator();
    node.type = type;
    node.frequency.value = frequency;
    node.connect(to);
    node.start(start);
    if (stop) node.stop(stop);
    return node;
  };
  const noiseFor = (seconds, shape) => {
    const buffer = out.createBuffer(1, Math.ceil(seconds * out.sampleRate), out.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * shape(i / data.length);
    }
    return buffer;
  };

  const limit = out.createDynamicsCompressor();
  limit.threshold.value = -10;
  limit.connect(out.destination);
  const main = gain(0.9, limit);
  const room = out.createConvolver();
  room.buffer = noiseFor(1.8, (t) => (1 - t) ** 3);
  room.connect(gain(0.35, main));
  const air = noiseFor(1.6, () => 1);

  const aura = gain(0, main);
  aura.connect(room);
  const tone = filter('lowpass', AURA[0].brightness, aura);
  let isHumming = false;

  /** Four soft voices, each a pair slightly out of tune, with a slow shimmer. */
  function startHum(at) {
    isHumming = true;
    const shimmer = gain(1, tone);
    wave('sine', 3.1, gain(0.22, shimmer.gain), at);
    for (const note of HUM) {
      const voice = gain(0.16, shimmer);
      wave('triangle', note * 0.997, voice, at);
      wave('triangle', note * 1.003, voice, at);
    }
    const sparkle = gain(0.012, aura);
    wave('sine', 0.7, gain(0.012, sparkle.gain), at);
    wave('sine', D6 * 2, sparkle, at);
  }

  function bell(frequency, at, level) {
    const body = gain(level, main);
    body.connect(room);
    for (const [times, share, fade] of BELL) {
      const part = gain(0, body);
      part.gain.setValueAtTime(0, at);
      part.gain.linearRampToValueAtTime(share, at + 0.004);
      part.gain.setTargetAtTime(0, at + 0.004, fade);
      wave('sine', frequency * times, part, at, at + fade * 7);
    }
  }

  /** Knuckles on wood. */
  function knock(at, level) {
    const body = gain(0, main);
    body.gain.setValueAtTime(level, at);
    body.gain.setTargetAtTime(0, at + 0.01, 0.045);
    const wood = wave('sine', 190, body, at, at + 0.4);
    wood.frequency.exponentialRampToValueAtTime(82, at + 0.07);
    const click = out.createBufferSource();
    click.buffer = air;
    click.connect(filter('bandpass', 1_100, body));
    click.start(at, 0, 0.05);
  }

  /** The lid flying open: a deep thump with air behind it. */
  function burst(at) {
    const body = gain(0, main);
    body.gain.setValueAtTime(0, at);
    body.gain.linearRampToValueAtTime(0.55, at + 0.012);
    body.gain.setTargetAtTime(0, at + 0.05, 0.2);
    const thump = wave('sine', 130, body, at, at + 1.4);
    thump.frequency.exponentialRampToValueAtTime(38, at + 0.35);
    const blast = gain(0, main);
    blast.connect(room);
    blast.gain.setValueAtTime(0.4, at);
    blast.gain.setTargetAtTime(0, at + 0.02, 0.14);
    const muffle = filter('lowpass', 3_200, blast);
    muffle.frequency.setValueAtTime(3_200, at);
    muffle.frequency.exponentialRampToValueAtTime(240, at + 0.7);
    const wind = out.createBufferSource();
    wind.buffer = air;
    wind.connect(muffle);
    wind.start(at, 0, 1);
  }

  /** Coins knocking together in the air, fewer and fewer. */
  function coins(at) {
    for (let i = 0; i < COINS; i++) {
      const later = 1.7 * (i / COINS) ** 1.6 + Math.random() * 0.06;
      const note = [D6, FS6, A6][i % 3] * (2 + Math.random() * 0.3);
      bell(note, at + later, 0.035 * (1 - (0.7 * i) / COINS));
    }
  }

  /** Air dragging the page in, which gets higher and louder until it's gone. */
  function rush(from, to) {
    const level = gain(0, main);
    level.connect(room);
    const band = filter('bandpass', 260, level);
    band.Q.value = 0.9;
    band.frequency.setValueAtTime(260, from);
    band.frequency.exponentialRampToValueAtTime(3_400, to);
    level.gain.setValueAtTime(0, from);
    level.gain.linearRampToValueAtTime(0.75, from + (to - from) * 0.72);
    level.gain.linearRampToValueAtTime(0, to + 0.25);
    // Paper flaps as it bends.
    const flap = wave('sine', 11, gain(0.16, level.gain), from, to);
    flap.frequency.linearRampToValueAtTime(26, to);
    const wind = out.createBufferSource();
    wind.buffer = air;
    wind.loop = true;
    wind.connect(band);
    wind.start(from);
    wind.stop(to + 0.3);
  }

  /** A chord that opens up as the view goes into the light. */
  function light(from, to) {
    const level = gain(0, main);
    level.connect(room);
    const open = filter('lowpass', 400, level);
    open.frequency.setValueAtTime(400, from);
    open.frequency.exponentialRampToValueAtTime(6_000, to);
    level.gain.setValueAtTime(0, from);
    level.gain.linearRampToValueAtTime(1.3, to - 0.25);
    level.gain.linearRampToValueAtTime(0, to + 0.1);
    for (const note of [...HUM, D5, A5]) {
      const voice = wave('sawtooth', note * 0.5, gain(0.09, open), from, to + 0.2);
      voice.frequency.exponentialRampToValueAtTime(note, to - 0.3);
    }
  }

  function playFilm(at) {
    burst(at + FILM.burst);
    coins(at + FILM.burst + 0.08);
    rush(...FILM.pull.map((seconds) => at + seconds));
    light(...FILM.light.map((seconds) => at + seconds));
  }

  return {
    tap(count) {
      const at = out.currentTime + 0.01;
      const isOpening = count === CHIMES.length;
      const { level, brightness } = AURA[count - 1];
      if (!isHumming) startHum(at);
      aura.gain.cancelScheduledValues(at);
      aura.gain.setTargetAtTime(level, at, 0.14);
      aura.gain.setTargetAtTime(0, at + (isOpening ? 1.8 : HUM_SECONDS), isOpening ? 0.3 : 1.2);
      tone.frequency.setTargetAtTime(brightness, at, 0.2);
      knock(at, isOpening ? 0.55 : 0.45);
      if (isOpening) playFilm(at);
      const [from, apart] = isOpening ? [FILM.burst, 0.065] : [0.03, 0.075];
      CHIMES[count - 1].forEach((note, i) => bell(note, at + from + i * apart, 0.13));
    },
  };
}

/**
 * The chest's sounds on the page, which stay silent wherever sound is off or can't be made.
 *
 * @param {Storage|undefined} storage
 */
export function createChestPlayer(storage) {
  let speaker = null;
  let sound = null;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) speaker?.suspend();
    else speaker?.resume();
  });
  return {
    /** Sets things up as a finger comes down, so the first chime isn't late. */
    prepare() {
      const Sound = window.AudioContext ?? window.webkitAudioContext;
      if (speaker || !Sound || isSoundOff(storage)) return;
      try {
        speaker = new Sound();
        sound = createChestSound(speaker);
      } catch {
        // The browser won't make sound. The chest works without it.
      }
    },
    tap(count) {
      this.prepare();
      speaker?.resume();
      sound?.tap(count);
    },
    /** Goes quiet and lets go of the speaker, for when the page is left. */
    close() {
      speaker?.close().catch(() => {});
      speaker = null;
      sound = null;
    },
  };
}
