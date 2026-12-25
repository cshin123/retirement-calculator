/** @param {string} id */
export const byId = (id) => document.getElementById(id);

export const prefersLessMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
