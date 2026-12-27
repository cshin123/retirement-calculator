import { gateFilmFor } from '../gate-films.js';
import { ChestOpening } from './chest-opening.js';
import { createChestPlayer } from './chest-sound.js';
import { browserStorage, byId, prefersLessMotion } from './dom.js';
import { drawPicture, prepareFonts } from './picture.js';

/** On a slow connection the sunset fills the page instead of a longer wait. */
const LOAD_WAIT_MS = 2_500;
/** Tells the 3D version to start inside the light, and since when it has been turning. */
const CAME_BY_CHEST = 'came-by-chest';

/** The pictures of the first two taps, in rows on one sheet, after one of the chest at rest. */
const TAPS_SHEET = new URL('../../assets/chest/taps.webp', import.meta.url).href;
const TAP_FRAMES = 14;
const TAP_FPS = 24;
const [SHEET_ACROSS, SHEET_DOWN] = [6, 5];

const WIPE = { duration: 620, easing: 'cubic-bezier(0.6, 0, 0.3, 1)', fill: 'forwards' };

/** A circle that starts at a point and grows until it covers a screen of this size. */
export function growingCircle({ x, y }, { width, height }) {
  const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
  const center = `at ${Math.round(x)}px ${Math.round(y)}px`;
  return [`circle(0px ${center})`, `circle(${Math.ceil(reach)}px ${center})`];
}

/** Opening the link somewhere else, such as a new tab, should leave this page alone. */
const opensElsewhere = ({ button, metaKey, ctrlKey, shiftKey, altKey }) =>
  button !== 0 || metaKey || ctrlKey || shiftKey || altKey;

function middleOf(element) {
  const box = element.getBoundingClientRect();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Starts loading the biggest parts of the 3D version, so there's less to wait for there. */
function loadAhead(href) {
  const films = Object.values(
    gateFilmFor({ width: window.innerWidth, height: window.innerHeight }),
  ).map((name) => `../assets/gate/${name}`);
  for (const file of ['', ...LOADED_AHEAD, ...films]) {
    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.href = new URL(file, href).href;
    document.head.append(link);
  }
}

function fillWithSunset(link, wipe) {
  const center = middleOf(link);
  const screen = { width: window.innerWidth, height: window.innerHeight };
  wipe.hidden = false;
  wipe.animate({ clipPath: growingCircle(center, screen) }, WIPE).finished.then(() => {
    window.location.assign(link.href);
  });
}

const inTime = (work) =>
  Promise.race([
    work,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Too slow')), LOAD_WAIT_MS);
    }),
  ]);

/** The 3D version uses it up, so reloading it there starts the usual way. */
function rememberTheChest(lightSince) {
  try {
    window.sessionStorage.setItem(CAME_BY_CHEST, String(lightSince));
  } catch {
    // Storage is blocked, so the 3D version starts with its usual loading screen.
  }
}

/** What the chest says after each tap. */
export const HINTS = ['Tap 3 times', '2 more taps', '1 more tap!', 'Here we go'];
const TAPS_TO_OPEN = HINTS.length - 1;

/** The biggest parts of the 3D version, from where its page is. */
export const LOADED_AHEAD = [
  '../vendor/three-0.160.0/three.module.min.js',
  '../src/island/main.js',
  '../src/island/world.js',
  '../src/island/music.js',
  '../styles/island.css',
  '../assets/chest/light.webp',
];

/** The treasure chest that opens the 3D version. Each tap opens it a little more. */
class Chest {
  #link = byId('open-3d');
  #hint = byId('chest-hint');
  #shown = document.querySelector('.chest-shown');
  #taps = 0;
  #sheet = null;
  #frame = 0;
  #endTap = () => {};
  /** A picture of the page without the chest, and what the page looked like for it. */
  #picture = null;

  get taps() {
    return this.#taps;
  }

  get isOpen() {
    return this.#taps === TAPS_TO_OPEN;
  }

  /** The square that the chest's pictures fill, by its middle. */
  get place() {
    const box = this.#shown.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, size: this.#shown.offsetWidth };
  }

  /** Loads the pictures of the first two taps. */
  prepare() {
    if (this.#sheet) return;
    this.#sheet = new Image();
    this.#sheet.src = TAPS_SHEET;
    this.#sheet.decode().catch(() => {});
  }

  /** @param {number} taps */
  show(taps) {
    this.#taps = taps;
    this.#link.dataset.taps = taps;
    this.#hint.textContent = HINTS[taps];
    if (taps > 0) return;
    cancelAnimationFrame(this.#frame);
    this.#shown.removeAttribute('style');
  }

  /** Resolves once the chest is still again, or the next tap comes. */
  async tap() {
    this.show(this.#taps + 1);
    if (this.isOpen) return;
    await this.#playTap(this.#taps);
  }

  #playTap(tap) {
    this.prepare();
    cancelAnimationFrame(this.#frame);
    this.#endTap();
    const startedAt = performance.now();
    return new Promise((resolve) => {
      this.#endTap = resolve;
      const draw = () => {
        const passed = Math.floor(((performance.now() - startedAt) / 1_000) * TAP_FPS);
        const at = Math.min(TAP_FRAMES - 1, passed);
        if (this.#sheet.complete && this.#sheet.naturalWidth) {
          this.#showFrame(1 + (tap - 1) * TAP_FRAMES + at);
        }
        if (passed < TAP_FRAMES) this.#frame = requestAnimationFrame(draw);
        else resolve();
      };
      draw();
    });
  }

  #showFrame(index) {
    const column = index % SHEET_ACROSS;
    const row = Math.floor(index / SHEET_ACROSS);
    Object.assign(this.#shown.style, {
      backgroundImage: `url("${TAPS_SHEET}")`,
      backgroundSize: `${SHEET_ACROSS * 100}% ${SHEET_DOWN * 100}%`,
      backgroundPosition: `${(column / (SHEET_ACROSS - 1)) * 100}% ${(row / (SHEET_DOWN - 1)) * 100}%`,
    });
  }

  /** Draws the picture, unless there's one that's still right. */
  getPicture() {
    const look = [
      window.scrollY,
      window.innerWidth,
      window.innerHeight,
      byId('result').textContent,
    ].join();
    if (this.#picture?.look !== look) {
      const picture = drawPicture((copy) => {
        // Lit as it is after two taps. The chest itself is in the film.
        copy.querySelector('#open-3d').dataset.taps = TAPS_TO_OPEN - 1;
        copy.querySelector('.chest-art').style.visibility = 'hidden';
        copy.querySelector('#chest-hint').textContent = HINTS[TAPS_TO_OPEN];
      });
      // Whoever needs it deals with it failing.
      picture.catch(() => {});
      this.#picture = { look, picture };
    }
    return this.#picture.picture;
  }
}

/**
 * Opens the 3D version from the chest, which pulls this page in and ends inside its light. The 3D
 * version starts in the same light. If the browser can't do that, sunset fills the screen instead,
 * and the 3D version starts on the same sunset.
 */
export function listenToOpen3d() {
  const link = byId('open-3d');
  const wipe = byId('wipe');
  const chest = new Chest();
  const opening = new ChestOpening();
  const sound = createChestPlayer(browserStorage());

  /** Doing the slow work before the last tap leaves nothing to wait for then. */
  function getReady() {
    if (chest.isOpen) return;
    // If it fails, it fails again when it's needed, and that's dealt with there.
    opening.warmUp(chest.getPicture()).catch(() => {});
  }

  async function open() {
    try {
      await inTime(opening.load(chest.getPicture()));
      if (!chest.isOpen) return;
      sound.tap(chest.taps);
      rememberTheChest(await opening.play(chest.place));
      window.location.assign(link.href);
    } catch (error) {
      console.warn(error);
      opening.stop();
      fillWithSunset(link, wipe);
    }
  }

  link.addEventListener(
    'pointerdown',
    () => {
      sound.prepare();
      chest.prepare();
      opening.prepare();
      prepareFonts();
      loadAhead(link.href);
    },
    { once: true },
  );
  link.addEventListener('pointerenter', () => chest.prepare(), { once: true });
  link.addEventListener('focus', prepareFonts, { once: true });
  link.addEventListener('click', (event) => {
    if (opensElsewhere(event) || prefersLessMotion()) return;
    event.preventDefault();
    if (chest.isOpen) return;
    // A key press or a screen reader opens it the first time.
    if (event.detail === 0) chest.show(TAPS_TO_OPEN);
    else chest.tap().then(getReady);
    if (chest.isOpen) open();
    else sound.tap(chest.taps);
  });
  window.addEventListener('pagehide', () => sound.close());
  // Coming back with the Back button shows the page as it was left, chest and all.
  window.addEventListener('pageshow', () => {
    for (const animation of wipe.getAnimations()) animation.cancel();
    wipe.hidden = true;
    opening.stop();
    chest.show(0);
  });
}
