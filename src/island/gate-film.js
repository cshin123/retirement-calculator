import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { ARRIVAL } from './arrival.js';
import { gateFilmFor } from '../gate-films.js';
import { smooth } from './math.js';
import { createSheet } from './sheet.js';

/* The way in up to the light behind the doors is the same for everyone, so it's played as a film.
   That looks better than a phone could draw it, and leaves the phone free to get the island ready.
   The island takes over inside the light, since it's made of the visitor's own numbers. */

const ASSETS = new URL('../../assets/gate/', import.meta.url);
const TYPE = 'video/mp4; codecs="avc1.640033"';
/** On a slow connection the gate is drawn instead, or skipped. */
const LOAD_WAIT_MS = 12_000;
/** The last of the film is all light, which then clears to show the island. */
const [, , CLEARS_FROM, CLEARED_BY] = ARRIVAL.throughLight;
const JOIN_MS = 350;
/** If the film stops for this long, the island goes on without it. */
const STALLED_MS = 1_200;

function makeVideo(blob, isLooping) {
  const video = document.createElement('video');
  Object.assign(video, {
    muted: true,
    playsInline: true,
    loop: isLooping,
    preload: 'auto',
    disableRemotePlayback: true,
  });
  return new Promise((resolve, reject) => {
    video.addEventListener('canplaythrough', () => resolve(video), { once: true });
    video.addEventListener('error', () => reject(video.error), { once: true });
    video.src = URL.createObjectURL(blob);
    video.load();
  });
}

async function fetchFilm(name, signal) {
  const response = await fetch(new URL(name, ASSETS), { signal });
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return new Blob([await response.arrayBuffer()], { type: 'video/mp4' });
}

/** The film of the gate, or null where it won't load or the browser won't play it by itself. */
export async function loadGateFilm() {
  if (!document.createElement('video').canPlayType(TYPE)) return null;
  const files = gateFilmFor({ width: window.innerWidth, height: window.innerHeight });
  const giveUp = new AbortController();
  let timer = 0;
  const tooSlow = new Promise((_, reject) => {
    timer = setTimeout(() => {
      giveUp.abort();
      reject(new Error('The film is taking too long'));
    }, LOAD_WAIT_MS);
  });
  const load = async () => {
    const [waiting, opening] = await Promise.all([
      fetchFilm(files.wait, giveUp.signal).then((blob) => makeVideo(blob, true)),
      fetchFilm(files.open, giveUp.signal).then((blob) => makeVideo(blob, false)),
    ]);
    // Some phones don't let a film start by itself while they're saving power.
    await waiting.play();
    waiting.pause();
    return createGateFilm(waiting, opening);
  };
  try {
    return await Promise.race([load(), tooSlow]);
  } catch (error) {
    console.warn(error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Pulls a picture of the page they came from into the doors, over the film. */
function pullPageIn(page, box) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  const { innerWidth: width, innerHeight: height } = window;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(width, height);
  const scene = new T.Scene();
  const camera = new T.Camera();
  const sheet = createSheet();
  const doors = new T.Vector2(0, 0);
  scene.add(sheet.mesh);
  sheet.show(page);
  box.append(renderer.domElement);
  let last = performance.now();
  const draw = (now) => {
    sheet.move(Math.min(0.06, Math.max(0, now - last) / 1_000), doors, width / height);
    last = now;
    if (sheet.isShowing && !box.hidden) {
      renderer.render(scene, camera);
      requestAnimationFrame(draw);
      return;
    }
    renderer.domElement.remove();
    renderer.dispose();
    renderer.forceContextLoss();
  };
  draw(last);
}

function createGateFilm(waiting, opening) {
  const box = document.createElement('div');
  box.id = 'gate-film';
  box.hidden = true;
  box.setAttribute('aria-hidden', 'true');
  box.append(waiting, opening);
  document.getElementById('view').after(box);

  /** When the film should have started, on the page's clock, or 0 when it isn't opening. */
  let startedAt = 0;
  let isClearing = false;
  let lastTime = 0;
  let movedAt = 0;
  const play = (video) => {
    video.play().catch((error) => console.warn(error));
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || box.hidden) return;
    // The film stops while nobody can see it, and so does the island.
    if (startedAt) startedAt = performance.now() - opening.currentTime * 1_000;
    movedAt = performance.now();
    play(startedAt ? opening : waiting);
  });

  function stop() {
    box.hidden = true;
    startedAt = 0;
    isClearing = false;
    waiting.pause();
    opening.pause();
  }

  return {
    /** True while the film hides the island completely. */
    get isCovering() {
      return !box.hidden && !isClearing;
    },
    /** Shows the gate, waiting. @param {HTMLImageElement} [page] is pulled into it first. */
    wait(page) {
      stop();
      box.style.opacity = 1;
      opening.style.opacity = 0;
      opening.currentTime = 0;
      box.hidden = false;
      play(waiting);
      if (page) pullPageIn(page, box);
    },
    open() {
      startedAt = movedAt = performance.now();
      lastTime = 0;
      play(opening);
      opening.style.opacity = 1;
      opening.animate([{ opacity: 0 }, { opacity: 1 }], { duration: JOIN_MS });
    },
    /**
     * Seconds since the gate started to open, going by the film, or null once the island counts
     * for itself. Call it on every frame.
     */
    follow() {
      if (box.hidden || !startedAt || isClearing) return null;
      const now = performance.now();
      const seconds = opening.currentTime;
      if (seconds !== lastTime) movedAt = now;
      lastTime = seconds;
      // The music started with the tap, so the film hurries a little if it started late.
      opening.playbackRate = (now - startedAt) / 1_000 - seconds > 0.04 ? 1.08 : 1;
      if (seconds < CLEARS_FROM && !opening.ended && now - movedAt < STALLED_MS) return seconds;
      isClearing = true;
      return null;
    },
    /** Lets the light clear. @param {number} seconds since the gate started to open. */
    clear(seconds) {
      if (!isClearing) return;
      box.style.opacity = 1 - smooth(CLEARS_FROM, CLEARED_BY, seconds);
      if (seconds > CLEARED_BY) stop();
    },
    stop,
  };
}
