import { byId } from '../ui/dom.js';
import { createMusic } from './music.js';
import { pickHtml, tappedValue } from './pick.js';
import { fanfareBefore, TUNES } from './tunes.js';

/** Long enough for the last notes to fade. */
const FADE_MS = 2_500;
/**
 * Seconds of sound to keep ready, so that drawing the island can't interrupt it. Browsers use far
 * less by default, for games where a tap has to be heard at once.
 */
const CUSHION = 0.1;
const OFF = { name: 'Off', about: 'No sound' };

const STORAGE_KEY = 'island-tune';
/** A browser that allows sound straight away does so within this long. */
const ALLOWED_WITHIN_MS = 500;
/** What the narrator can say. Each one is a recording in `assets/`. */
export const RECORDINGS = [
  'welcome',
  'hiker',
  'mountain',
  'lighthouse-reached',
  'lighthouse-missed',
  'house',
];
const FIRST_TUNE = 'sunset';
/** The taps and keys after which browsers allow sound. */
const ALLOWING_EVENTS = ['pointerup', 'click', 'keydown'];

/** The tune to start with: the one picked last time, or '' if that was Off. */
export function loadTune(storage) {
  try {
    const saved = storage?.getItem(STORAGE_KEY);
    if (saved === '' || Object.hasOwn(TUNES, saved)) return saved;
  } catch {
    // Storage is blocked, so start with the first tune.
  }
  return FIRST_TUNE;
}

export function saveTune(storage, id) {
  try {
    storage?.setItem(STORAGE_KEY, id);
  } catch {
    // Storage is full or blocked. The choice still works for this visit.
  }
}

/**
 * The music button and its list. Music starts by itself unless it was turned off before. The
 * tunes are worked out on the device, so only the fanfare and the narrator are downloaded.
 *
 * @param {Storage|undefined} storage
 * @returns {{setStorm: (isOn: boolean) => void, needsTap: () => Promise<boolean>, say: (id: string) => void, stopTalking: () => void, waitAtGate: () => void, playFanfare: (leadIn: number) => void, stopFanfare: () => void}}
 *   `needsTap` tells whether the browser is holding the music back until a tap.
 */
export function createPlayer(storage) {
  const Sound = window.AudioContext ?? window.webkitAudioContext;
  let music = null;
  let speaker = null;
  let isStormy = false;
  let isOff = false;
  /** True once something has played, so the browser has allowed sound. */
  let hasBegun = false;
  const recordings = new Map();
  /** The downloads that have begun, by what they're of. */
  const loading = new Map();
  /** When the fanfare's first big chord is due, on the page's clock. */
  let fanfareDue = 0;
  if (!Sound)
    return {
      setStorm() {},
      needsTap: async () => false,
      say() {},
      stopTalking() {},
      waitAtGate() {},
      playFanfare() {},
      stopFanfare() {},
    };

  const button = byId('music');
  const dialog = byId('tunes');
  const list = byId('tune-list');

  function show() {
    const playing = music?.playing ?? '';
    const label = playing ? `Music, playing ${TUNES[playing].name}` : 'Music, off';
    button.classList.toggle('on', Boolean(playing));
    button.setAttribute('aria-label', label);
    list.innerHTML = [['', OFF], ...Object.entries(TUNES)]
      .map(([id, { name, about }]) =>
        pickHtml({
          attributes: `data-tune="${id}" aria-pressed="${id === playing}"`,
          title: name,
          side: id && id === playing ? 'Playing' : '',
          text: about,
        }),
      )
      .join('');
  }

  /** Builds the instruments. It takes a moment, so it's done while the page loads. */
  function tuneUp(id) {
    speaker ??= new Sound({ latencyHint: CUSHION });
    music = createMusic(speaker);
    if (isStormy) music.storm(true);
    music.prepare(id);
  }

  /** The cushion delays the sound a little, so the fanfare starts early to meet the picture. */
  function playFanfareIn(leadIn) {
    if (!music) return;
    const delay = speaker.outputLatency || speaker.baseLatency || 0;
    music.playFanfare(Math.max(Math.min(leadIn, 0.6), leadIn - delay));
    const id = music.playing;
    if (!id) return;
    const file = fanfareBefore(id);
    // It plays from wherever the fanfare has got to if it takes a while to load.
    loadRecording(`fanfare/${file}`).then(() => {
      const recording = recordings.get(`fanfare/${file}`);
      if (recording && fanfareDue && music.playing === id) music.joinFanfare(recording);
    });
  }

  function play(id) {
    try {
      if (id && !music) tuneUp(id);
      if (id) speaker.resume();
      if (id) hasBegun = true;
      // The tap that allows sound can come while the gate opens.
      const leadIn = (fanfareDue - performance.now()) / 1_000;
      const isFanfareNext = Boolean(id) && leadIn > 0.3;
      if (isFanfareNext) music.waitAtGate();
      music?.play(id);
      if (isFanfareNext) playFanfareIn(leadIn);
      if (music && !id) {
        setTimeout(() => {
          if (!music.playing) speaker.suspend();
        }, FADE_MS);
      }
    } catch {
      // The browser won't make sound, so take the button away.
      button.hidden = true;
    }
    show();
  }

  /** Plays as soon as the browser allows sound, which is often not until the first tap. */
  function playWhenAllowed(id) {
    try {
      tuneUp(id);
    } catch {
      button.hidden = true;
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const begin = () => {
      if (speaker.state !== 'running' || signal.aborted) return;
      controller.abort();
      if (!hasBegun && !isOff) play(id);
      if (document.hidden) speaker.suspend();
    };
    const allow = () => speaker.resume().then(begin, () => {});
    for (const name of ALLOWING_EVENTS) {
      window.addEventListener(name, allow, { signal, capture: true, passive: true });
    }
    allow();
  }

  /**
   * Loads one of the narrator's lines or a fanfare, once. Without them, the words on the screen
   * and the tune still play their part.
   */
  function loadRecording(id) {
    if (!loading.has(id)) loading.set(id, fetchRecording(id));
    return loading.get(id);
  }
  async function fetchRecording(id) {
    try {
      const response = await fetch(new URL(`../../assets/${id}.mp3`, import.meta.url));
      if (!response.ok) return;
      recordings.set(id, await speaker.decodeAudioData(await response.arrayBuffer()));
    } catch {
      // It didn't load, or the browser can't play it.
    }
  }

  button.hidden = false;
  show();
  const firstTune = loadTune(storage);
  if (firstTune) {
    playWhenAllowed(firstTune);
    RECORDINGS.forEach((id) => loadRecording(id));
  }
  button.addEventListener('click', () => dialog.showModal());
  dialog.addEventListener('click', ({ target }) => {
    if (target === dialog) dialog.close();
  });
  list.addEventListener('click', (event) => {
    const id = tappedValue(event, 'tune');
    if (id === undefined) return;
    play(id);
    isOff = !id;
    saveTune(storage, id);
    list.querySelector(`[data-tune="${id}"]`).focus();
  });
  // Leaving the page stops the sound, and coming back picks it up.
  document.addEventListener('visibilitychange', () => {
    if (!music?.playing) return;
    if (document.hidden) speaker.suspend();
    else speaker.resume();
  });

  return {
    async needsTap() {
      if (!speaker || hasBegun || isOff) return false;
      await new Promise((resolve) => {
        setTimeout(resolve, ALLOWED_WITHIN_MS);
      });
      return !hasBegun;
    },
    /** Plays one of the narrator's lines, if the music is on. */
    say(id) {
      if (recordings.has(id) && music?.playing) music.say(recordings.get(id));
    },
    stopTalking() {
      music?.stopVoice();
    },
    /** Keeps the tune for later, so only the sea is heard. */
    waitAtGate() {
      const next = music?.playing || firstTune;
      if (music && next) loadRecording(`fanfare/${fanfareBefore(next)}`);
      music?.waitAtGate();
    },
    /** Builds up to the first big chord over `leadIn` seconds. The tune follows it. */
    playFanfare(leadIn) {
      fanfareDue = performance.now() + leadIn * 1_000;
      playFanfareIn(leadIn);
    },
    stopFanfare() {
      fanfareDue = 0;
      music?.stopFanfare();
    },
    setStorm(isOn) {
      isStormy = isOn;
      music?.storm(isOn);
    },
  };
}
