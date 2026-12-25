import { byId, prefersLessMotion } from './dom.js';
import { leavePicture, prepareFonts, takePicture } from './picture.js';

/** A slow phone gets the sunset instead of a wait. */
const PICTURE_WAIT_MS = 1_400;
/** How long the chest takes to open and fill the page with light. */
const CHEST_MS = 1_250;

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

function fillWithSunset(link, wipe) {
  const box = link.getBoundingClientRect();
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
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

/**
 * Opens the chest, then the 3D version with a picture of this page, which gets pulled into the scene there. If
 * the browser can't take one, it fills the screen with sunset from the button instead, and the 3D
 * version starts on the same sunset.
 */
export function listenToOpen3d() {
  const link = byId('open-3d');
  const wipe = byId('wipe');
  let isLeaving = false;
  link.addEventListener('pointerenter', prepareFonts, { once: true });
  link.addEventListener('focus', prepareFonts, { once: true });
  link.addEventListener('click', (event) => {
    if (opensElsewhere(event) || prefersLessMotion()) return;
    event.preventDefault();
    if (isLeaving) return;
    isLeaving = true;
    // Everything about the open chest is a transition, so the picture shows it open already.
    link.classList.add('is-open');
    const opened = new Promise((resolve) => {
      setTimeout(resolve, CHEST_MS);
    });
    inTime(leavePicture()).then(
      () => opened.then(() => window.location.assign(link.href)),
      () => opened.then(() => fillWithSunset(link, wipe)),
    );
  });
  // Coming back with the Back button shows the page as it was left, sunset and all.
  window.addEventListener('pageshow', () => {
    for (const animation of wipe.getAnimations()) animation.cancel();
    wipe.hidden = true;
    link.classList.remove('is-open');
    isLeaving = false;
  });
}
