import { AVERAGE_BENEFIT } from '../engine/constants.js';
import { filingStatus } from '../engine/tax.js';
import { EXAMPLE_IDS, FIELDS, isValid, parseNumber, showValue } from '../fields.js';
import { byId } from './dom.js';

/**
 * One question in the guide.
 *
 * @typedef {object} Question
 * @property {string} id Box it fills in.
 * @property {string} ask
 * @property {string} [hint]
 * @property {string} [other] Label of the second button.
 * @property {(store: import('../store.js').Store) => void} [useOther]
 *   What that button does. Without it, the question is skipped.
 * @property {(store: import('../store.js').Store) => boolean} [applies]
 */

const fillWith = (id, value) => (store) => store.fill(id, value);
const isStillWorking = (store) =>
  !store.isFilledIn('retire') || store.values.retire > store.values.age;

/** @type {Question[]} */
export const QUESTIONS = [
  { id: 'age', ask: 'How old are you?' },
  {
    id: 'retire',
    ask: 'Is there an age you’d like to retire?',
    hint: 'If not, we’ll find the earliest one that works.',
    other: 'As soon as I can',
    useOther: (store) => store.clear('retire'),
  },
  {
    id: 'status',
    ask: 'Are you single or married?',
    hint: 'If you’re married, answer for the two of you together from here on.',
  },
  {
    id: 'k401',
    ask: 'How much is in your 401(k)?',
    hint: 'Add any 403(b) or traditional IRA.',
    other: 'I don’t have one',
    useOther: fillWith('k401', 0),
  },
  {
    id: 'k401c',
    ask: 'How much goes into it each month?',
    hint: 'Yours plus your employer’s match.',
    other: 'Nothing now',
    useOther: fillWith('k401c', 0),
    applies: isStillWorking,
  },
  {
    id: 'roth',
    ask: 'How much is in your Roth IRA?',
    hint: 'Add any Roth 401(k).',
    other: 'I don’t have one',
    useOther: fillWith('roth', 0),
  },
  {
    id: 'rothc',
    ask: 'How much goes into the Roth each month?',
    other: 'Nothing now',
    useOther: fillWith('rothc', 0),
    applies: isStillWorking,
  },
  {
    id: 'other',
    ask: 'Any other savings?',
    hint: 'Bank accounts, brokerage, CDs.',
    other: 'None',
    useOther: fillWith('other', 0),
  },
  {
    id: 'spend',
    ask: 'What would you spend in a month once you’re retired?',
    hint: 'Food, car, travel, fun. Leave out housing, health care and taxes.',
  },
  {
    id: 'ss',
    ask: 'What will Social Security pay you each month?',
    hint: 'The age 67 amount from ssa.gov/myaccount. If you already get it, enter your check.',
    other: 'Not sure, use the average',
    useOther: (store) => store.fill('ss', AVERAGE_BENEFIT[filingStatus(store.values.status)]),
  },
  {
    id: 'home',
    ask: 'What is your home worth?',
    hint: 'A rough guess is fine.',
    other: 'I don’t own one',
    useOther: fillWith('home', 0),
  },
  {
    id: 'mbal',
    ask: 'How much is left on the mortgage?',
    other: 'It’s paid off',
    useOther: fillWith('mbal', 0),
    applies: (store) => store.values.home > 0,
  },
  {
    id: 'mpay',
    ask: 'What’s the monthly mortgage payment?',
    hint: 'Just principal and interest, if you know it.',
    other: 'Not sure',
    applies: (store) => store.values.home > 0 && store.values.mbal > 0,
  },
];

/** Asks for the main numbers one question at a time. */
export class Guide {
  #store;
  #onDone;
  #index = 0;
  #dialog = byId('guide');
  #input = byId('guide-input');

  /**
   * @param {import('../store.js').Store} store
   * @param {() => void} onDone
   */
  constructor(store, onDone) {
    this.#store = store;
    this.#onDone = onDone;
    this.#listen();
  }

  /** Opens at the first question without an answer. */
  open() {
    this.#store.remember();
    const isOpen = ({ id }) => EXAMPLE_IDS.includes(id) && !this.#store.isFilledIn(id);
    this.#index = Math.max(0, QUESTIONS.findIndex(isOpen));
    this.#dialog.showModal();
    this.#ask();
  }

  #close() {
    this.#dialog.close();
    this.#onDone();
  }

  #applies(index) {
    return QUESTIONS[index].applies?.(this.#store) ?? true;
  }

  #next() {
    this.#index++;
    while (this.#index < QUESTIONS.length && !this.#applies(this.#index)) {
      // A question that doesn't apply means zero, so it no longer counts as an example.
      const { id } = QUESTIONS[this.#index];
      if (EXAMPLE_IDS.includes(id)) this.#store.fill(id, 0);
      this.#index++;
    }
    if (this.#index >= QUESTIONS.length) this.#close();
    else this.#ask();
  }

  #back() {
    do this.#index--;
    while (this.#index > 0 && !this.#applies(this.#index));
    this.#index = Math.max(0, this.#index);
    this.#ask();
  }

  #ask() {
    const { id, ask, hint = '', other = 'Skip for now' } = QUESTIONS[this.#index];
    const field = FIELDS[id];
    const isChoice = field.kind === 'choice';
    const isAnswered = this.#store.isFilledIn(id);
    const isLast = this.#index === QUESTIONS.length - 1;

    byId('guide-question').textContent = ask;
    byId('guide-hint').textContent = hint;
    byId('guide-error').textContent = '';
    byId('guide-progress').style.width = `${((this.#index + 1) / QUESTIONS.length) * 100}%`;
    byId('guide-back').style.visibility = this.#index ? 'visible' : 'hidden';
    byId('guide-number').hidden = isChoice;
    byId('guide-choices').hidden = !isChoice;
    byId('guide-dollar').hidden = field.kind !== 'money';
    byId('guide-next').hidden = isChoice;
    byId('guide-next').textContent = isLast ? 'Show my answer' : 'Next';
    byId('guide-other').textContent = other;
    byId('guide-other').hidden = isChoice;
    if (isChoice) return;

    this.#input.value = isAnswered ? showValue(field, this.#store.values[id]) : '';
    this.#input.placeholder = field.kind === 'money' ? '0' : '';
    this.#input.focus();
  }

  #submit() {
    const { id } = QUESTIONS[this.#index];
    const field = FIELDS[id];
    if (field.kind === 'choice') return;
    const value = parseNumber(this.#input.value);
    if (!isValid(field, value)) {
      byId('guide-error').textContent = Number.isNaN(value)
        ? 'Type a number, or use the other button.'
        : `That should be between ${showValue(field, field.min)} and ${showValue(field, field.max)}.`;
      this.#input.focus();
      return;
    }
    this.#store.fill(id, value);
    this.#next();
  }

  /** Adds commas while typing a dollar amount. */
  #tidyInput() {
    byId('guide-error').textContent = '';
    if (FIELDS[QUESTIONS[this.#index].id].kind !== 'money') return;
    const digits = this.#input.value.replace(/[^\d.]/g, '');
    if (digits && !digits.endsWith('.') && Number.isFinite(Number(digits))) {
      this.#input.value = Number(digits).toLocaleString('en-US');
    }
  }

  #listen() {
    this.#input.addEventListener('input', () => this.#tidyInput());
    byId('guide-form').addEventListener('submit', (event) => {
      event.preventDefault();
      this.#submit();
    });
    byId('guide-choices').addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      this.#store.fill(QUESTIONS[this.#index].id, button.dataset.value);
      this.#next();
    });
    byId('guide-other').addEventListener('click', () => {
      QUESTIONS[this.#index].useOther?.(this.#store);
      this.#next();
    });
    byId('guide-back').addEventListener('click', () => this.#back());
    byId('guide-close').addEventListener('click', () => this.#close());
    this.#dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.#close();
    });
  }
}
