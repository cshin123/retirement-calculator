/** @param {string} id */
export const byId = (id) => document.getElementById(id);

export const prefersLessMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The browser's storage, or nothing where the browser blocks it. */
export function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** Lets arrow keys move through a group of radio-style buttons. */
export function onArrowKeys(element, move) {
  const steps = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  element.addEventListener('keydown', (event) => {
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    move(step);
  });
}
