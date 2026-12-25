import {
  ASSUMPTIONS,
  EXAMPLE_IDS,
  EXTRA_GROUPS,
  FIELDS,
  isValid,
  MAIN_GROUPS,
  parseNumber,
  showValue,
} from '../fields.js';
import { byId } from '../ui/dom.js';

const UNIT = { money: ['$', ''], percent: ['', '%'], age: ['', ''], choice: ['', ''] };

function controlHtml({ id, kind, min, options }) {
  if (kind === 'choice') {
    const choices = options.map(([value, text]) => `<option value="${value}">${text}</option>`);
    return `<select id="${id}">${choices.join('')}</select>`;
  }
  // Phone number pads have no minus sign, so boxes that allow one get the full keyboard.
  return `<input id="${id}" inputmode="${min < 0 ? 'text' : 'decimal'}" autocomplete="off"
    enterkeyhint="next" aria-describedby="${id}-error" />`;
}

function fieldHtml(field) {
  const { id, label, hint, kind } = field;
  const [before, after] = UNIT[kind];
  return `
    <div class="field" id="${id}-field">
      <label for="${id}">
        ${label} <em id="${id}-status"></em>${hint ? `<small>${hint}</small>` : ''}
      </label>
      <span class="box">${before}${controlHtml(field)}${after}</span>
      <div class="error" id="${id}-error"></div>
    </div>`;
}

const fieldsHtml = (fields) => fields.map(fieldHtml).join('');

const groupHtml = ({ title, fields }) =>
  `<fieldset><legend>${title}</legend>${fieldsHtml(fields)}</fieldset>`;

const extraGroupHtml = ({ title, fields }) => `
  <details>
    <summary>${title}</summary>
    <fieldset aria-label="${title}">${fieldsHtml(fields)}</fieldset>
  </details>`;

export function buildForm() {
  const assumptions = { title: 'Assumptions behind the answer', fields: ASSUMPTIONS };
  byId('fields').innerHTML =
    [...MAIN_GROUPS, assumptions].map(groupHtml).join('') +
    EXTRA_GROUPS.map(extraGroupHtml).join('');
}

function statusText(id, isFilledIn) {
  if (isFilledIn) return '';
  if (id === 'retire') return 'your earliest age';
  if (ASSUMPTIONS.some((field) => field.id === id)) return 'assumption';
  return EXAMPLE_IDS.includes(id) ? 'example' : 'our guess';
}

const showError = (id, message) => {
  byId(`${id}-error`).textContent = message;
};

/**
 * Shows the stored values, leaving alone the box being typed in.
 *
 * @param {import('../store.js').Store} store
 * @param {{force?: boolean}} [options] Replace every box and clear errors.
 */
export function syncForm(store, { force = false } = {}) {
  for (const [id, field] of Object.entries(FIELDS)) {
    const control = byId(id);
    const isFilledIn = store.isFilledIn(id);
    if (force || (!isFilledIn && document.activeElement !== control)) {
      control.value = showValue(field, store.values[id]);
    }
    if (force) showError(id, '');
    byId(`${id}-field`).classList.toggle('guess', !isFilledIn);
    byId(`${id}-status`).textContent = statusText(id, isFilledIn);
  }
}

/** The value in a box if it can be used. Otherwise it says why not, and gives nothing. */
export function readBox(store, id, isFinished) {
  const field = FIELDS[id];
  const control = byId(id);
  const value = field.kind === 'choice' ? control.value : parseNumber(control.value);
  if (isValid(field, value)) {
    showError(id, '');
    if (isFinished && field.kind !== 'choice') control.value = showValue(field, value);
    return value;
  }
  const kind = field.kind === 'age' ? 'a whole number' : 'a number';
  const range = `${showValue(field, field.min)} to ${showValue(field, field.max)}`;
  const current = showValue(field, store.values[id]);
  // Half-typed numbers are often too small, so wait before complaining.
  const isWrong = isFinished || value > field.max;
  showError(id, isWrong ? `Enter ${kind} from ${range}. Still using ${current}.` : '');
  return undefined;
}

/** Typing replaces what's in a box, and Enter goes to the next one. */
export function makeBoxesEasyToFill() {
  const form = byId('fields');
  form.addEventListener('focusin', ({ target }) => {
    if (!target.matches('input')) return;
    setTimeout(() => {
      if (document.activeElement === target) target.select();
    }, 0);
  });
  form.addEventListener('keydown', ({ key, target }) => {
    if (key !== 'Enter' || !target.matches('input')) return;
    const boxes = [...form.querySelectorAll('input')].filter((box) => box.offsetParent);
    const next = boxes[boxes.indexOf(target) + 1];
    if (next) next.focus();
    else target.blur();
  });
}
