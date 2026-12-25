import { byId } from '../ui/dom.js';

/** How long to hold a button before it repeats, and then how often. */
const HOLD_MS = 420;
const REPEAT_MS = 110;

/** Colors the part of the track before the thumb. */
export function fillTrack(slider) {
  const share = (slider.value - slider.min) / (slider.max - slider.min || 1);
  slider.style.setProperty('--at', `${share * 100}%`);
}

/**
 * Makes the − and + buttons beside the sliders work, tapped or held down.
 *
 * @param {(id: string, value: number) => void} onChange
 */
export function listenToDials(onChange) {
  let timer = 0;
  let wasHeld = false;
  const stop = () => clearTimeout(timer);

  function nudge({ dataset: { dial, by } }) {
    const slider = byId(`${dial}-slider`);
    const [now, min, max] = [slider.value, slider.min, slider.max].map(Number);
    const value = Math.min(max, Math.max(min, now + Number(by)));
    if (value === now) return;
    slider.value = value;
    fillTrack(slider);
    onChange(dial, value);
  }

  for (const button of document.querySelectorAll('[data-dial]')) {
    const repeat = () => {
      wasHeld = true;
      nudge(button);
      timer = setTimeout(repeat, REPEAT_MS);
    };
    button.addEventListener('pointerdown', () => {
      wasHeld = false;
      stop();
      timer = setTimeout(repeat, HOLD_MS);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      button.addEventListener(type, stop);
    }
    button.addEventListener('click', () => {
      if (!wasHeld) nudge(button);
      wasHeld = false;
    });
    button.addEventListener('contextmenu', (event) => event.preventDefault());
  }
}
