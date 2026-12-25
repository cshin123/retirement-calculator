import {
  ASSUMPTIONS,
  EXAMPLE_IDS,
  EXTRA_GROUPS,
  FIELDS,
  MAIN_GROUPS,
  showValue,
} from '../fields.js';
import { byId } from './dom.js';

const UNIT = { money: ['$', ''], percent: ['', '%'], age: ['', ''] };

function controlHtml(field) {
  if (field.kind === 'choice') {
    const options = field.options.map(
      ([value, text]) => `<option value="${value}">${text}</option>`,
    );
    return `<select id="${field.id}">${options.join('')}</select>`;
  }
  const [before, after] = UNIT[field.kind];
  // Phone number pads have no minus sign, so boxes that allow one get the full keyboard.
  const keyboard = field.min < 0 ? 'text' : 'decimal';
  return `<span class="box">${before}<input id="${field.id}" inputmode="${keyboard}"
    autocomplete="off" aria-describedby="${field.id}-error" />${after}</span>`;
}

const fieldHtml = (field) => `
  <div class="field" id="${field.id}-field">
    <div>
      <label for="${field.id}">
        ${field.label} <span class="visually-hidden" id="${field.id}-status"></span>
        ${field.hint ? `<span class="hint">${field.hint}</span>` : ''}
      </label>
      ${controlHtml(field)}
    </div>
    <div class="error" id="${field.id}-error"></div>
  </div>`;

const mainGroupHtml = ({ title, fields }) => `
  <fieldset><legend>${title}</legend>${fields.map(fieldHtml).join('')}</fieldset>`;

const extraGroupHtml = ({ title, fields }) => `
  <details>
    <summary>${title}</summary>
    <fieldset class="extra-fields" aria-label="${title}">${fields.map(fieldHtml).join('')}</fieldset>
  </details>`;

const stepButton = ({ id, label }, direction, sign) =>
  `<button class="step-button" data-field="${id}" data-direction="${direction}"
    aria-label="${label}: ${direction > 0 ? 'more' : 'less'}">${sign}</button>`;

const assumptionHtml = (field) => `
  <div class="assumption" id="${field.id}-field">
    <span class="badge" id="${field.id}-status"></span>
    <label for="${field.id}">${field.label}<span class="hint">${field.hint}</span></label>
    <div class="stepper">
      ${stepButton(field, -1, '−')}${controlHtml(field)}${stepButton(field, 1, '+')}
    </div>
    <div class="error" id="${field.id}-error"></div>
  </div>`;

const isAssumption = (id) => ASSUMPTIONS.some((field) => field.id === id);

export function buildForm() {
  byId('assumption-fields').innerHTML = ASSUMPTIONS.map(assumptionHtml).join('');
  byId('main-fields').innerHTML = MAIN_GROUPS.map(mainGroupHtml).join('');
  byId('extra-fields').innerHTML = EXTRA_GROUPS.map(extraGroupHtml).join('');
}

function statusText(id, isFilledIn) {
  if (isAssumption(id)) return isFilledIn ? 'Your number' : 'Our assumption';
  if (isFilledIn) return '';
  if (id === 'retire') return '(your earliest age)';
  return EXAMPLE_IDS.includes(id) ? '(example number)' : '(our guess)';
}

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
    byId(`${id}-status`).textContent = statusText(id, isFilledIn);
    byId(`${id}-field`).classList.toggle('is-guess', !isFilledIn);
  }
}

export function showError(id, message) {
  byId(`${id}-error`).textContent = message;
}
