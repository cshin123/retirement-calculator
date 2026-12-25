import { byId } from '../ui/dom.js';
import { loadLooks, LOOK_PAGES, randomizeLook, saveLooks } from './looks.js';
import { tappedValue } from './pick.js';

const dotHtml = (key, now, [name, color]) => `
  <button class="dot" data-key="${key}" data-value="${color}" aria-pressed="${color === now}"
    aria-label="${name}" title="${name}" style="--c:${color}"></button>`;

const chipHtml = (key, now, [value, name]) => `
  <button class="chip" data-key="${key}" data-value="${value}"
    aria-pressed="${value === now}">${name}</button>`;

/** Colors that have nothing to color. */
const hasNothingToColor = {
  hatColor: ({ hat }) => hat === 'none',
  bagColor: ({ bag }) => bag === 'none',
  hairColor: ({ hair, beard }) => hair === 'bald' && beard === 'none',
};

/** The controls for dressing the hikers. */
export class Editor {
  /** Which hiker is being changed, or null while the editor is closed. */
  who = null;
  #page = Object.keys(LOOK_PAGES)[0];
  #looks;
  #storage;
  #world;

  /**
   * @param {object} world
   * @param {Storage|undefined} storage
   */
  constructor(world, storage) {
    this.#world = world;
    this.#storage = storage;
    this.#looks = loadLooks(storage);
    world.setLooks(this.#looks);
    this.#listen();
  }

  get isOpen() {
    return this.who !== null;
  }

  /** @param {boolean} isCouple Offers the partner's look too. */
  open(isCouple) {
    byId('who').hidden = !isCouple;
    byId('editor-title').hidden = isCouple;
    this.#choose(0);
  }

  close() {
    this.who = null;
    this.#world.edit(null);
  }

  #choose(who) {
    this.who = who;
    this.#world.edit(who);
    this.#world.setLooks(this.#looks, who);
    this.#show();
  }

  #show() {
    const look = this.#looks[this.who];
    for (const button of byId('who').children) {
      button.setAttribute('aria-pressed', Number(button.dataset.who) === this.who);
    }
    byId('pages').innerHTML = Object.keys(LOOK_PAGES)
      .map((name) => {
        const isOn = name === this.#page;
        return `<button data-page="${name}" aria-pressed="${isOn}">${name}</button>`;
      })
      .join('');
    byId('parts').innerHTML = LOOK_PAGES[this.#page]
      .filter(({ key }) => !hasNothingToColor[key]?.(look))
      .filter(({ key }) => key !== 'petColor' || this.#looks[0].pet !== 'none')
      .map((part) => this.#partHtml(part))
      .join('');
  }

  #partHtml({ key, label, colors, options, shared }) {
    const now = this.#looks[shared ? 0 : this.who][key];
    const items = colors
      ? colors.map((color) => dotHtml(key, now, color))
      : options.map((option) => chipHtml(key, now, option));
    return `<div role="group" aria-label="${label}">
      <h3>${label}</h3><div class="items">${items.join('')}</div>
    </div>`;
  }

  #save() {
    this.#world.setLooks(this.#looks, this.who);
    saveLooks(this.#storage, this.#looks);
    this.#show();
  }

  #listen() {
    byId('who').addEventListener('click', (event) => {
      const who = tappedValue(event, 'who');
      if (who) this.#choose(Number(who));
    });
    byId('pages').addEventListener('click', (event) => {
      const page = tappedValue(event, 'page');
      if (!page) return;
      this.#page = page;
      this.#show();
      byId('parts').scrollTop = 0;
      byId('pages').querySelector('[aria-pressed=true]').focus({ preventScroll: true });
    });
    byId('parts').addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const { key, value } = button.dataset;
      // There's one pet, and it belongs to the first hiker.
      this.#looks[key.startsWith('pet') ? 0 : this.who][key] = value;
      this.#save();
      const same = `[data-key="${key}"][data-value="${value}"]`;
      byId('parts').querySelector(same)?.focus({ preventScroll: true });
    });
    byId('surprise').addEventListener('click', () => {
      randomizeLook(this.#looks, this.who);
      this.#save();
    });
  }
}
