/* Just the island, with everything else put away. It works by itself, and where the browser can
   give the page the whole screen as well, it asks for that too. iPhones can't. */

/** How long the way back stays bright before it fades into the picture. */
const FADE_MS = 3_000;

/**
 * @param {object} options
 * @param {HTMLElement} options.open The button that goes in.
 * @param {HTMLElement} options.close The button that comes back out.
 * @param {() => void} options.onChange Called once the controls have gone, or are back.
 */
export function createFullView({ open, close, onChange }) {
  const page = document.documentElement;
  let isOn = false;
  let timer = 0;

  function show() {
    close.classList.remove('faint');
    clearTimeout(timer);
    timer = setTimeout(() => close.classList.add('faint'), FADE_MS);
  }

  function set(on) {
    if (on === isOn) return;
    isOn = on;
    document.body.classList.toggle('bare', on);
    close.hidden = !on;
    if (on) {
      show();
      // Refused inside some apps, which is fine: the controls are out of the way regardless.
      page.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {});
    } else {
      clearTimeout(timer);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
    (on ? close : open).focus({ preventScroll: true });
    onChange();
  }

  open.addEventListener('click', () => set(true));
  close.addEventListener('click', () => set(false));
  // The phone's own back gesture leaves the full screen, so the controls come back with it.
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) set(false);
  });
  window.addEventListener('keydown', ({ key }) => {
    if (key === 'Escape') set(false);
  });
  return {
    get isOn() {
      return isOn;
    },
    /** Brings the way back into sight for a moment. */
    show,
  };
}
