import { gateFilmFor } from '../gate-films.js';
import { createChestPlayer } from './chest-sound.js';
import { browserStorage, byId, prefersLessMotion } from './dom.js';
import { drawPicture, leavePicture, prepareFonts, takePicture } from './picture.js';

/** A slow phone gets the sunset instead of a wait. */
const PICTURE_WAIT_MS = 1_400;
/** How long the chest takes to open and fill the page with light. */
const OPENING_MS = 1_250;
/** How long a tap's glow takes to settle. */
const GLOW_MS = 260;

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
    // One that came too late would show up after the sunset.
    takePicture();
    window.location.assign(link.href);
  });
}

const inTime = (work) =>
  Promise.race([
    work,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Too slow')), PICTURE_WAIT_MS);
    }),
  ]);

const wait = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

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
];

const JOLT = [0, -5, 5, -3, 3, 0].map((turn) => ({ transform: `rotate(${turn}deg)` }));

/** The treasure chest that opens the 3D version. Each tap makes it glow brighter. */
class Chest {
  #link = byId('open-3d');
  #hint = byId('chest-hint');
  #taps = 0;
  /** A picture of the page with the chest open, and what the page looked like for it. */
  #picture = null;

  get taps() {
    return this.#taps;
  }

  get isOpen() {
    return this.#taps === TAPS_TO_OPEN;
  }

  /** @param {number} taps */
  show(taps) {
    this.#taps = taps;
    this.#link.dataset.taps = taps;
    this.#hint.textContent = HINTS[taps];
  }

  tap() {
    this.show(this.#taps + 1);
    if (this.isOpen) return;
    this.#link.querySelector('svg').animate(JOLT, { duration: 380, easing: 'ease-out' });
    // Drawing it now, between taps, leaves nothing slow to do while the chest opens.
    if (this.#taps === 1) wait(GLOW_MS).then(() => this.getPicture());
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
        copy.querySelector('#open-3d').dataset.taps = TAPS_TO_OPEN;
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
 * Opens the 3D version from the chest, with a picture of this page that gets pulled into the
 * scene there. If the browser can't take one, it fills the screen with sunset instead, and the 3D
 * version starts on the same sunset.
 */
export function listenToOpen3d() {
  const link = byId('open-3d');
  const wipe = byId('wipe');
  const chest = new Chest();
  const sound = createChestPlayer(browserStorage());
  link.addEventListener(
    'pointerdown',
    () => {
      sound.prepare();
      prepareFonts();
      loadAhead(link.href);
    },
    { once: true },
  );
  link.addEventListener('focus', prepareFonts, { once: true });
  link.addEventListener('click', (event) => {
    if (opensElsewhere(event) || prefersLessMotion()) return;
    event.preventDefault();
    if (chest.isOpen) return;
    // A key press or a screen reader opens it the first time.
    if (event.detail === 0) chest.show(TAPS_TO_OPEN);
    else chest.tap();
    sound.tap(chest.taps);
    if (!chest.isOpen) return;
    const opened = wait(OPENING_MS);
    inTime(chest.getPicture())
      .then((picture) => leavePicture(picture, middleOf(link.querySelector('svg'))))
      .then(
        () => opened.then(() => window.location.assign(link.href)),
        () => opened.then(() => fillWithSunset(link, wipe)),
      );
  });
  window.addEventListener('pagehide', () => sound.close());
  // Coming back with the Back button shows the page as it was left, sunset and all.
  window.addEventListener('pageshow', () => {
    for (const animation of wipe.getAnimations()) animation.cancel();
    wipe.hidden = true;
    chest.show(0);
  });
}
