import { byId, prefersLessMotion } from './dom.js';

/** The animation, in opening.css, that takes the scene away to show the page. */
const LEAVE = 'opening-leave';
const SKIP_EVENTS = ['click', 'keydown', 'wheel', 'touchmove'];

const root = document.documentElement;
const leaveAnimation = () =>
  byId('opening')
    .getAnimations()
    .find(({ animationName }) => animationName === LEAVE);

export const isOpeningPlaying = () => root.classList.contains('opening');

/**
 * Waits for the opening to start leaving, which is the moment to bring in the page behind it.
 * Tapping, scrolling or any key skips ahead. The scene is all CSS, so it leaves on time even if
 * this never runs.
 *
 * @returns {Promise<void>} Resolves straight away if there's no opening.
 */
export function openingLeaves() {
  const leave = isOpeningPlaying() && leaveAnimation();
  if (!leave) {
    root.classList.remove('opening');
    return Promise.resolve();
  }
  leave.finished
    .catch(() => {})
    .then(() => {
      root.classList.remove('opening');
    });
  const { delay } = leave.effect.getComputedTiming();
  if (leave.currentTime >= delay) return Promise.resolve();

  return new Promise((resolve) => {
    const controller = new AbortController();
    const { signal } = controller;
    const skip = () => {
      for (const animation of byId('opening').getAnimations({ subtree: true })) {
        animation.currentTime = delay;
      }
    };
    for (const name of SKIP_EVENTS) {
      window.addEventListener(name, skip, { signal, passive: true });
    }
    byId('opening').addEventListener(
      'animationstart',
      ({ animationName }) => {
        if (animationName !== LEAVE) return;
        controller.abort();
        resolve();
      },
      { signal },
    );
  });
}

/** Offers to play the opening again, to anyone who's happy with motion. */
export function listenToReplay(onLeave) {
  const button = byId('replay-opening');
  button.hidden = prefersLessMotion();
  button.addEventListener('click', (event) => {
    // This same click would otherwise skip the opening it starts.
    event.stopPropagation();
    window.scrollTo(0, 0);
    root.classList.add('opening');
    openingLeaves().then(onLeave);
  });
}
