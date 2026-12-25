import { byId } from '../ui/dom.js';
import { createMusic } from './music.js';
import { pickHtml, tappedValue } from './pick.js';
import { TUNES } from './tunes.js';

/** Long enough for the last notes to fade. */
const FADE_MS = 2_500;
const OFF = { name: 'Off', about: 'No sound' };

const STORAGE_KEY = 'island-tune';
/** A browser that allows sound straight away does so within this long. */
const ALLOWED_WITHIN_MS = 500;
const WELCOME_URL = new URL('../../assets/welcome.mp3', import.meta.url);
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
 * sound is worked out on the device, so there's nothing to download.
 *
 * @param {Storage|undefined} storage
 * @returns {{setStorm: (isOn: boolean) => void, needsTap: () => Promise<boolean>, turnOff: () => void, swell: () => void, sayWelcome: () => void, playFanfare: () => void, stopFanfare: () => void}}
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
  let welcome = null;
  if (!Sound)
    return {
      setStorm() {},
      needsTap: async () => false,
      turnOff() {},
      swell() {},
      sayWelcome() {},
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
  function tuneUp() {
    speaker ??= new Sound();
    music = createMusic(speaker);
    if (isStormy) music.storm(true);
  }

  function play(id) {
    try {
      if (id && !music) tuneUp();
      if (id) speaker.resume();
      if (id) hasBegun = true;
      music?.play(id);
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
      tuneUp();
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

  /** The narrator's welcome. Without it, the words on the screen still say it. */
  async function loadWelcome() {
    try {
      const response = await fetch(WELCOME_URL);
      if (response.ok) welcome = await speaker.decodeAudioData(await response.arrayBuffer());
    } catch {
      // It didn't load, or the browser can't play it.
    }
  }

  button.hidden = false;
  show();
  const firstTune = loadTune(storage);
  if (firstTune) {
    playWhenAllowed(firstTune);
    loadWelcome();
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
    turnOff() {
      isOff = true;
      saveTune(storage, '');
      play('');
    },
    /** Says "Welcome to Retirement Island", if the music is on. */
    sayWelcome() {
      if (welcome && music?.playing) music.say(welcome);
    },
    /** For going through the gate, if the music is on. The tune starts over after it. */
    playFanfare() {
      if (music?.playing) music.playFanfare();
    },
    stopFanfare() {
      music?.stopFanfare();
    },
    /** A deep swell under the music, for the gate opening. */
    swell() {
      if (music?.playing) music.swell();
    },
    setStorm(isOn) {
      isStormy = isOn;
      music?.storm(isOn);
    },
  };
}
