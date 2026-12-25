import { byId, prefersLessMotion } from './dom.js';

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

/**
 * Fills the screen with sunset from the "See it in 3D" button, then opens the 3D version. That
 * page starts on the same sunset, so the two join up.
 */
export function listenToOpen3d() {
  const link = byId('open-3d');
  const wipe = byId('wipe');
  link.addEventListener('click', (event) => {
    if (opensElsewhere(event) || prefersLessMotion()) return;
    event.preventDefault();
    const box = link.getBoundingClientRect();
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const screen = { width: window.innerWidth, height: window.innerHeight };
    wipe.hidden = false;
    wipe.animate({ clipPath: growingCircle(center, screen) }, WIPE).finished.then(() => {
      window.location.assign(link.href);
    });
  });
  // Coming back with the Back button shows the page as it was left, sunset and all.
  window.addEventListener('pageshow', () => {
    for (const animation of wipe.getAnimations()) animation.cancel();
    wipe.hidden = true;
  });
}
