import { byId } from './dom.js';

/**
 * One tip, pointing at a part of the page.
 *
 * @typedef {object} Tip
 * @property {string[]} targets Ids to point at. The first one showing is used.
 * @property {string} title
 * @property {string} text
 */

/** @type {Tip[]} */
export const TIPS = [
  {
    targets: ['start-guide', 'open-guide'],
    title: 'Start with your numbers',
    text: 'The page opens with a made-up example. Tap this button to answer one short question at a time. Rough numbers are fine.',
  },
  {
    targets: ['result'],
    title: 'Read your answer',
    text: 'This is the soonest you can retire and have the money last, unless you picked an age yourself. “Your number” is the savings you’d need by then.',
  },
  {
    targets: ['controls'],
    title: 'Try a “what if”',
    text: 'Drag a slider or switch the house plan. The answer changes as you go. The assumptions are just below, and you can change those too.',
  },
  {
    targets: ['steps'],
    title: 'See what helps most',
    text: 'These show what would improve your plan. Tap “Try it” to test one. The Undo button above puts it back.',
  },
];

const STORAGE_KEY = 'retnum1-tips-seen';
/** Lets the hill finish rising before the tips appear. */
const FIRST_VISIT_DELAY_MS = 1_600;
const SPACE = 12;
const HALO = 8;

/**
 * Top of the card, in pixels from the top of the screen: below the highlighted
 * part, or above it, or at the bottom of the screen if neither has room.
 */
export function placeCard({ top, bottom }, cardHeight, screenHeight) {
  const lowest = screenHeight - cardHeight - SPACE;
  if (bottom + SPACE <= lowest) return bottom + SPACE;
  const above = top - SPACE - cardHeight;
  return above >= SPACE ? above : Math.max(SPACE, lowest);
}

/** Four quick tips on how to use the page. */
export class Tour {
  #storage;
  #onFinish;
  #index = 0;
  #dialog = byId('tour');

  /**
   * @param {Storage|undefined} storage
   * @param {() => void} onFinish Called when someone taps the last button.
   */
  constructor(storage, onFinish) {
    this.#storage = storage;
    this.#onFinish = onFinish;
    this.#listen();
  }

  /** True if seen, or if it can't be remembered and would open on every visit. */
  static wasSeen(storage) {
    try {
      return !storage || storage.getItem(STORAGE_KEY) !== null;
    } catch {
      return true;
    }
  }

  static markSeen(storage) {
    try {
      storage?.setItem(STORAGE_KEY, '1');
    } catch {
      // The tips may show again next time, which does no harm.
    }
  }

  /** Opens after a moment, unless the person has already started on their own. */
  openOnFirstVisit() {
    if (Tour.wasSeen(this.#storage)) return;
    const events = ['pointerdown', 'keydown', 'wheel'];
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      this.open();
    }, FIRST_VISIT_DELAY_MS);
    for (const name of events) {
      window.addEventListener(
        name,
        () => {
          clearTimeout(timer);
          controller.abort();
        },
        { signal: controller.signal, passive: true },
      );
    }
  }

  open() {
    Tour.markSeen(this.#storage);
    this.#index = 0;
    this.#dialog.showModal();
    this.#show();
  }

  #close() {
    this.#dialog.close();
    window.scrollTo(0, 0);
  }

  #move(step) {
    this.#index += step;
    if (this.#index < TIPS.length) {
      this.#show();
      return;
    }
    this.#close();
    this.#onFinish();
  }

  #show() {
    const { title, text } = TIPS[this.#index];
    const isLast = this.#index === TIPS.length - 1;
    byId('tour-count').textContent = `Tip ${this.#index + 1} of ${TIPS.length}`;
    byId('tour-title').textContent = title;
    byId('tour-text').textContent = text;
    byId('tour-back').hidden = this.#index === 0;
    byId('tour-next').textContent = isLast ? 'Enter my numbers' : 'Next';
    byId('tour-close').textContent = isLast ? 'Close' : 'Skip';
    this.#scrollToTarget();
    this.#place();
    byId('tour-next').focus({ preventScroll: true });
  }

  #target() {
    const elements = TIPS[this.#index].targets.map(byId);
    return elements.find((element) => element.offsetParent !== null) ?? elements[0];
  }

  /** Puts the target near the top, leaving the space under it for the card. */
  #scrollToTarget() {
    const { top } = this.#target().getBoundingClientRect();
    window.scrollTo({ top: Math.max(0, window.scrollY + top - 60), behavior: 'instant' });
  }

  #place() {
    const card = byId('tour-card');
    const screenHeight = this.#dialog.clientHeight;
    const cardHeight = card.offsetHeight;
    const rect = this.#target().getBoundingClientRect();
    const top = rect.top - HALO;
    // A long target is cut off so the card never covers what it points at.
    const lowest = screenHeight - cardHeight - 2 * SPACE;
    const bottom = Math.max(top + 60, Math.min(rect.bottom + HALO, lowest));

    Object.assign(byId('tour-spotlight').style, {
      left: `${rect.left - HALO}px`,
      top: `${top}px`,
      width: `${rect.width + 2 * HALO}px`,
      height: `${bottom - top}px`,
    });
    card.style.top = `${placeCard({ top, bottom }, cardHeight, screenHeight)}px`;
  }

  #listen() {
    byId('tour-next').addEventListener('click', () => this.#move(1));
    byId('tour-back').addEventListener('click', () => this.#move(-1));
    byId('tour-close').addEventListener('click', () => this.#close());
    this.#dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.#close();
    });
    window.addEventListener('resize', () => {
      if (this.#dialog.open) this.#place();
    });
  }
}
