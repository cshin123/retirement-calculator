import { EXAMPLE_VALUES, FIELDS, GUESSES, isValid } from './fields.js';

/** @typedef {import('./engine/types.js').HousePlan} HousePlan */

export const HOUSE_PLANS = ['keep', 'down', 'rent'];
const STORAGE_KEY = 'retnum1';
const UNDO_LIMIT = 50;

const blankState = () => ({ v: { ...EXAMPLE_VALUES }, t: {}, plan: 'keep' });
const copy = (state) => JSON.parse(JSON.stringify(state));

/**
 * Holds what the person has typed, with undo and saving in the browser.
 *
 * The saved form is `{ v: values, t: touched, plan }`. Values are only read
 * back for boxes the person filled in, so new examples reach old visitors.
 */
export class Store {
  #state = blankState();
  #history = [];
  #editing = null;
  #storage;

  /** @param {Pick<Storage, 'getItem'|'setItem'>} [storage] */
  constructor(storage) {
    this.#storage = storage;
  }

  get values() {
    return this.#state.v;
  }

  /** @returns {HousePlan} */
  get housePlan() {
    return this.#state.plan;
  }

  get canUndo() {
    return this.#history.length > 0;
  }

  isFilledIn(id) {
    return Boolean(this.#state.t[id]);
  }

  /**
   * Changes a box. Changes to the same box in a row count as one undo step.
   *
   * @param {string} id
   * @param {number|string} value
   * @param {string} [source] What is being edited, if not the box itself.
   */
  edit(id, value, source = id) {
    if (this.#editing !== source) {
      this.remember();
      this.#editing = source;
    }
    this.fill(id, value);
  }

  /** Ends a run of changes, so the next one gets its own undo step. */
  endEdit() {
    this.#editing = null;
  }

  /** Fills in a box without adding an undo step. */
  fill(id, value) {
    this.#state.v[id] = value;
    this.#state.t[id] = 1;
  }

  /** Goes back to a guess for a box. */
  clear(id) {
    delete this.#state.t[id];
    this.#state.v[id] = EXAMPLE_VALUES[id];
  }

  /** Sets a worked-out value for a box the person hasn't filled in. */
  suggest(id, value) {
    if (!this.isFilledIn(id)) this.#state.v[id] = value;
  }

  /** @param {HousePlan} plan */
  choosePlan(plan) {
    this.#state.plan = plan;
  }

  /** Adds an undo step holding the state as it is now. */
  remember() {
    this.#editing = null;
    this.#history.push(copy(this.#state));
    if (this.#history.length > UNDO_LIMIT) this.#history.shift();
  }

  undo() {
    if (!this.canUndo) return;
    this.#state = this.#history.pop();
    this.#editing = null;
  }

  reset() {
    this.remember();
    this.#state = blankState();
  }

  /** Works out guesses again from the boxes that are filled in. */
  refreshGuesses() {
    for (const [id, guess] of Object.entries(GUESSES)) this.suggest(id, guess(this.values));
  }

  save() {
    try {
      this.#storage?.setItem(STORAGE_KEY, JSON.stringify(this.#state));
    } catch {
      // Private browsing can refuse storage. The page still works without it.
    }
  }

  load() {
    try {
      this.restore(JSON.parse(this.#storage?.getItem(STORAGE_KEY) ?? 'null'));
    } catch {
      // Unreadable saved data is ignored, and the example is shown.
    }
  }

  /** Takes in saved data, skipping anything that isn't valid. */
  restore(saved) {
    if (!saved?.v) return;
    for (const [id, field] of Object.entries(FIELDS)) {
      if (saved.t?.[id] && isValid(field, saved.v[id])) this.fill(id, saved.v[id]);
    }
    if (HOUSE_PLANS.includes(saved.plan)) this.choosePlan(saved.plan);
  }
}
