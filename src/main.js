import { analyze, comparePlans } from './analysis.js';
import {
  ASSUMPTIONS,
  EXAMPLE_IDS,
  FIELDS,
  isValid,
  parseNumber,
  showValue,
  stepValue,
} from './fields.js';
import { HOUSE_PLANS, Store } from './store.js';
import { waysToAdjust, waysToRetireSooner } from './suggestions.js';
import { browserStorage, byId, onArrowKeys, prefersLessMotion } from './ui/dom.js';
import { buildForm, showError, syncForm } from './ui/form.js';
import { Guide } from './ui/guide.js';
import { Hill } from './ui/hill.js';
import { isOpeningPlaying, listenToReplay, openingLeaves } from './ui/opening.js';
import { Tour } from './ui/tour.js';
import {
  renderAmounts,
  renderAnswer,
  renderHouse,
  renderNotices,
  renderQuestions,
  renderRisks,
  renderSteps,
  renderSummaryBar,
  renderYears,
} from './ui/render.js';
import { listenToOpen3d } from './ui/wipe.js';
import { questionsAsText, resultsAsText } from './wording.js';

/** Wait after a slider stops before updating the rest of the page. */
const SETTLE_MS = 180;

const store = new Store(browserStorage());
let hill;
let analysis;
let comparison;
let steps = [];
let settleTimer = 0;

function sceneOf({ household, housePlan, ownsHome, result }) {
  return {
    firstAge: household.age,
    lastAge: Math.max(household.end, household.age + 1),
    retireAge: result.retireAge,
    need: result.need,
    have: result.have,
    shortAge: result.shortAge,
    points: result.years.map(({ age, balance }) => ({ age, balance })),
    house: ownsHome && housePlan !== 'rent' ? housePlan : null,
  };
}

/** Updates the answer and the hill only, to keep up with a moving slider. */
function updateAnswer(motion) {
  analysis = analyze(store);
  syncForm(store);
  renderAnswer(analysis, store);
  hill.show(sceneOf(analysis), motion);
}

function update(motion = 'glide') {
  clearTimeout(settleTimer);
  updateAnswer(motion);
  comparison = comparePlans(analysis);
  const wantsSooner = analysis.picksEarliest && !analysis.canRetireNow;
  steps = wantsSooner ? waysToRetireSooner(analysis) : waysToAdjust(analysis, comparison);

  renderSteps(analysis, steps);
  renderHouse(analysis, comparison);
  renderNotices(analysis);
  renderRisks(analysis);
  renderYears(analysis);
  renderSummaryBar(analysis);
  byId('undo').disabled = !store.canUndo;
}

/** Shows a change that may have touched any box. */
function refresh(motion) {
  syncForm(store, { force: true });
  update(motion);
  store.save();
}

function choosePlan(plan) {
  if (plan === store.housePlan) return;
  store.remember();
  store.choosePlan(plan);
  update();
  store.save();
}

function readBox(id, isFinished) {
  const field = FIELDS[id];
  const text = byId(id).value;
  const value = field.kind === 'choice' ? text : parseNumber(text);
  if (isValid(field, value)) {
    showError(id, '');
    store.edit(id, value);
    update();
    store.save();
    return;
  }
  // Half-typed numbers are often too small, so wait before complaining.
  const isTooBig = value > field.max;
  const kind = field.kind === 'age' ? 'a whole number' : 'a number';
  const range = `${showValue(field, field.min)} to ${showValue(field, field.max)}`;
  const current = showValue(field, store.values[id]);
  showError(
    id,
    isFinished || isTooBig ? `Enter ${kind} from ${range}. Still using ${current}.` : '',
  );
}

function listenToBoxes() {
  const main = document.querySelector('main');
  main.addEventListener('focusin', () => store.endEdit());
  main.addEventListener('input', ({ target }) => {
    if (FIELDS[target.id]) readBox(target.id, false);
  });
  main.addEventListener('change', ({ target }) => {
    const field = FIELDS[target.id];
    if (!field || field.kind === 'choice') return;
    readBox(target.id, true);
    if (isValid(field, parseNumber(target.value))) {
      target.value = showValue(field, store.values[target.id]);
    }
  });
}

function listenToSlider(id) {
  const slider = byId(`${id}-slider`);
  slider.addEventListener('input', () => {
    store.edit(id, Number(slider.value), slider.id);
    byId(id).value = showValue(FIELDS[id], store.values[id]);
    showError(id, '');
    updateAnswer('jump');
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => update('jump'), SETTLE_MS);
  });
  slider.addEventListener('change', () => {
    store.endEdit();
    update('jump');
    store.save();
  });
}

function listenToPlanButtons(id) {
  const group = byId(id);
  group.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button) choosePlan(button.dataset.plan);
  });
  onArrowKeys(group, (step) => {
    const next = HOUSE_PLANS.indexOf(store.housePlan) + step + HOUSE_PLANS.length;
    choosePlan(HOUSE_PLANS[next % HOUSE_PLANS.length]);
    group.querySelector('[aria-checked="true"]').focus();
  });
}

function listenToAssumptions() {
  byId('assumption-fields').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const { field: id, direction } = button.dataset;
    const value = stepValue(FIELDS[id], store.values[id], Number(direction));
    if (value === store.values[id]) return;
    store.edit(id, value, `${id}-step`);
    byId(id).value = showValue(FIELDS[id], value);
    showError(id, '');
    update();
    store.save();
  });
  byId('reset-assumptions').addEventListener('click', () => {
    store.remember();
    for (const { id } of ASSUMPTIONS) store.clear(id);
    refresh();
  });
  byId('change-assumptions').addEventListener('click', () => {
    const behavior = prefersLessMotion() ? 'auto' : 'smooth';
    byId('assumptions').scrollIntoView({ behavior });
    byId('assumptions-title').focus({ preventScroll: true });
  });
}

function tryStep({ change = {}, housePlan }) {
  store.remember();
  if (housePlan) store.choosePlan(housePlan);
  for (const [id, value] of Object.entries(change)) store.fill(id, value);
  refresh();
  byId('result').scrollIntoView({ behavior: prefersLessMotion() ? 'auto' : 'smooth' });
}

async function copyText(text) {
  const fallback = byId('copy-fallback');
  try {
    await navigator.clipboard.writeText(text);
    fallback.hidden = true;
    byId('copy-status').textContent = 'Copied.';
  } catch {
    fallback.hidden = false;
    fallback.value = text;
    fallback.select();
    byId('copy-status').textContent = 'Copying was blocked. Select the text below to copy it.';
  }
}

/** @returns {Tour} */
function listenToButtons() {
  const guide = new Guide(store, () => {
    window.scrollTo(0, 0);
    refresh('rise');
  });
  byId('start-guide').addEventListener('click', () => guide.open());
  byId('open-guide').addEventListener('click', () => guide.open());
  const tour = new Tour(browserStorage(), () => guide.open());
  byId('open-tour').addEventListener('click', () => tour.open());
  listenToReplay(raiseHill);
  listenToOpen3d();
  byId('undo').addEventListener('click', () => {
    store.undo();
    refresh();
  });
  byId('reset').addEventListener('click', () => {
    store.reset();
    refresh();
  });
  byId('use-earliest').addEventListener('click', () => {
    store.remember();
    store.clear('retire');
    refresh();
  });
  byId('steps').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button) tryStep(steps[button.dataset.step]);
  });
  byId('copy-questions').addEventListener('click', () => copyText(questionsAsText()));
  byId('copy-results').addEventListener('click', () => {
    const hasExamples = EXAMPLE_IDS.some((id) => !store.isFilledIn(id));
    copyText(resultsAsText(analysis, comparison, hasExamples));
  });
  return tour;
}

/** Shows the summary bar once the answer has scrolled away. */
function watchAnswer() {
  const observer = new IntersectionObserver((entries) => {
    byId('summary-bar').hidden = entries.at(-1).isIntersecting;
  });
  observer.observe(byId('sky'));
}

const raiseHill = () => hill.show(sceneOf(analysis), 'rise');

function start() {
  buildForm();
  renderQuestions();
  hill = new Hill(renderAmounts);
  listenToBoxes();
  listenToSlider('retire');
  listenToSlider('spend');
  listenToPlanButtons('plan-switch');
  listenToPlanButtons('plan-cards');
  listenToAssumptions();
  const tour = listenToButtons();
  watchAnswer();
  store.load();

  const hasOpening = isOpeningPlaying();
  refresh(hasOpening ? 'jump' : 'rise');
  openingLeaves().then(() => {
    if (hasOpening) raiseHill();
    tour.openOnFirstVisit();
  });
}

start();
