import { analyze, comparePlans, measureRisks, risksFor } from '../analysis.js';
import { EXAMPLE_IDS, FIELDS } from '../fields.js';
import { dollars, escapeHtml, roundForDisplay, shortDollars, yearCount } from '../format.js';
import { findNotices } from '../notices.js';
import { Store } from '../store.js';
import { waysToAdjust, waysToRetireSooner } from '../suggestions.js';
import { browserStorage, byId, prefersLessMotion } from '../ui/dom.js';
import { takePicture } from '../ui/picture.js';
import {
  compareInWords,
  earliestText,
  gapText,
  headline,
  lastsText,
  PLAN_NAMES,
  retiringWhen,
  stepsHeading,
} from '../wording.js';
import { createScreenKeeper } from './awake.js';
import { cardFor } from './cards.js';
import { fillTrack, listenToDials } from './dials.js';
import { Editor } from './editor.js';
import { Entrance, hasEntered } from './entrance.js';
import { loadFinish } from './finish.js';
import { buildForm, makeBoxesEasyToFill, readBox, syncForm } from './form.js';
import { createLabels } from './labels.js';
import { FRAME_LIMIT_MS, pickLook, rememberSlow, settledLook } from './look-choice.js';
import { FIRST_LOOKS } from './looks.js';
import { pickHtml, tappedValue } from './pick.js';
import { analyzeMoving, milestones, planOnIsland } from './plans.js';
import { createPlayer } from './player.js';
import { tourLines } from './tour.js';
import { walkInWords } from './walk.js';
import { createWorld } from './world.js';

/** Waits before redoing the slower parts of the page. */
const SETTLE_MS = { typing: 160, slider: 220, button: 350 };
/** Years a second on the walk, slower around retirement day so there's time to look. */
const WALK_SPEED = { usual: 2.1, nearRetirement: 0.75 };
/** How far down to swipe a sheet to put it away. */
const SWIPE_PX = 36;
const FONTS_WAIT_MS = 1_500;
const PHOTOS_WAIT_MS = 8_000;

const TABS = [
  { id: 'plan', name: 'Plan', title: '', icon: 'M5 21V4M5 4h12l-3 4 3 4H5' },
  {
    id: 'numbers',
    name: 'Numbers',
    title: 'Your numbers',
    icon: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4v6M8 14v6',
  },
  {
    id: 'house',
    name: 'House',
    title: 'The house',
    icon: 'M3 11l9-7 9 7M6 9.5V20h12V9.5M10 20v-6h4v6',
  },
  {
    id: 'storms',
    name: 'What if',
    title: 'What if…',
    icon: 'M7 15a4 4 0 010-8 5.5 5.5 0 0110.5-.5A4.3 4.3 0 0117 15M12 12l-2 4h4l-2 5',
  },
  {
    id: 'sooner',
    name: 'Ideas',
    title: 'Ideas',
    icon: 'M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5.9 1.2.9 2.1h5.2c0-.9.3-1.6.9-2.1A6 6 0 0012 3z',
  },
];

const phone = window.matchMedia('(max-width: 859px)');
const isStill = prefersLessMotion();
const store = new Store(browserStorage());
const labels = createLabels(byId('labels'));
const keepScreenOn = createScreenKeeper(navigator);

/** @type {ReturnType<typeof createWorld>|null} Null where the browser can't draw 3D. */
let world = null;
/** @type {Editor|null} */
let editor = null;
/** @type {Entrance|null} */
let entrance = null;
/** @type {ReturnType<typeof createPlayer>} */
let player;
/** @type {import('../analysis.js').Analysis} */
let analysis;
/** @type {import('./plans.js').IslandPlan} The plan on the island, with any storm in it. */
let shown;
let signs = [];
/** @type {import('../analysis.js').Risk|null} */
let storm = null;
/** What the open card is about, and what it offers. */
let card = null;
let choices = [];
/** The walker's age, or null when nobody is walking. */
let walk = null;
let openTabId = 'plan';
/** The part of the screen that no panel covers. */
let area = { x: 0, y: 0, w: 1, h: 1 };
let settleTimer = 0;
let queuedFrame = 0;

const money = (amount) => dollars(roundForDisplay(amount));
const focusOn = (element) => element?.focus({ preventScroll: true });

// ---------- slower results, worked out once for each plan and only when shown ----------

let slowResults = { of: null };
function once(name, work) {
  if (slowResults.of !== analysis) slowResults = { of: analysis };
  slowResults[name] ??= work();
  return slowResults[name];
}
const getComparison = () => once('comparison', () => comparePlans(analysis));
const getRisks = () => once('risks', () => measureRisks(analysis));
const getSteps = () =>
  once('steps', () =>
    analysis.picksEarliest && !analysis.canRetireNow
      ? waysToRetireSooner(analysis)
      : waysToAdjust(analysis, getComparison()),
  );

// ---------- the answer and the island ----------

function answerWords() {
  if (!storm) return headline(analysis);
  const { result, household } = shown;
  const opening = `Retiring ${retiringWhen(result)}, the money would`;
  if (result.shortAge === null) {
    return {
      label: storm.name,
      answer: 'Still lasts',
      explanation: `${opening} still last to ${household.end}.`,
    };
  }
  return {
    label: storm.name,
    answer: `Out at ${result.shortAge}`,
    explanation: `${opening} run out at ${result.shortAge} instead of lasting to ${household.end}.`,
  };
}

function showAnswerWords({ label, answer, explanation }) {
  const { need, have, retireAge, yearsToRetirement } = shown.result;
  byId('label').textContent = label;
  byId('answer').textContent = answer;
  byId('answer').classList.toggle('long', answer.length > (phone.matches ? 8 : 14));
  byId('says').textContent = explanation;
  byId('plan-says').textContent = explanation;
  const when = yearsToRetirement ? `at ${retireAge}` : 'now';
  const haveLabel = yearsToRetirement ? 'You’re on track for' : 'You have';
  byId('figures').innerHTML = `
    <div><span>Your number ${when}</span><b>${money(need)}</b></div>
    <div><span>${haveLabel}</span><b>${money(have)}</b></div>`;
}

function showActions() {
  byId('clear').hidden = !storm;
  byId('hiker').hidden = !world || Boolean(storm);
  byId('earliest').hidden = analysis.picksEarliest || (Boolean(storm) && phone.matches);
  byId('earliest').textContent =
    analysis.earliest === null ? 'Undo my age' : `Back to ${analysis.earliest}`;
}

function showSliders() {
  const { household, result } = analysis;
  const retire = byId('retire-slider');
  retire.min = household.age;
  retire.max = Math.max(75, household.age + 6, result.retireAge);
  retire.value = result.retireAge;
  byId('retire-out').textContent = result.retireAge;

  const spend = byId('spend-slider');
  // The range would slip out from under a thumb that's being dragged.
  if (document.activeElement !== spend) {
    spend.max = Math.max(8_000, Math.ceil((household.spend * 1.8) / 1_000) * 1_000);
  }
  spend.value = household.spend;
  spend.setAttribute('aria-valuetext', dollars(household.spend));
  byId('spend-out').textContent = dollars(household.spend);
  fillTrack(retire);
  fillTrack(spend);
}

function showIsland({ label, answer }, isInstant, isMoving) {
  if (!world) return;
  const lineEvery = world.setPlan(shown.scene, isInstant);
  const next = milestones(shown, analysis);
  if (!isMoving && JSON.stringify(next) !== JSON.stringify(signs)) {
    signs = next;
    world.setSigns(signs);
  }
  byId('scale').textContent =
    `Tap the flag, a sign, the house or the lighthouse to learn more. Each line around the mountain is ${shortDollars(lineEvery)}.`;
  const { have, retireAge, shortAge } = shown.result;
  const ending =
    shortAge === null
      ? `The path reaches the lighthouse at ${shown.household.end}.`
      : `The path goes under water at ${shortAge}.`;
  byId('view').setAttribute(
    'aria-label',
    `Your savings drawn as an island. ${label}: ${answer}. The peak is ${money(have)} at ${retireAge}. ${ending} Arrow keys turn it.`,
  );
  updateLabels();
}

const updateLabels = () => {
  if (world) labels.update({ plan: shown, analysis, signs, storm, isSmall: phone.matches });
};

/**
 * Updates the answer and the island.
 *
 * @param {{isInstant?: boolean, moving?: 'retire'|'spend'}} [options] `moving` is a slider being
 *   dragged, which skips the slower math.
 */
function updateAnswer({ isInstant = false, moving } = {}) {
  analysis = moving
    ? analyzeMoving(analysis, moving, store.values[moving], { needsSaferAge: !phone.matches })
    : analyze(store);
  shown = planOnIsland(analysis, storm);
  const words = answerWords();
  showAnswerWords(words);
  showActions();
  showSliders();
  showIsland(words, isInstant, Boolean(moving));
}

// ---------- what's under each tab ----------

function showHouse() {
  const { household, ownsHome, housePlan } = analysis;
  if (!ownsHome) {
    byId('house-says').textContent =
      'You don’t have a home in your numbers, so the island shows a rental. Add one under Numbers to compare.';
    byId('house-list').innerHTML = '';
    return;
  }
  const comparison = getComparison();
  byId('house-says').textContent = compareInWords(comparison, household.age);
  byId('house-list').innerHTML = comparison
    .map(({ plan, result, earliest }) => {
      const equity = shortDollars(roundForDisplay(Math.max(0, result.homeEquity)));
      return pickHtml({
        attributes: `role="radio" aria-checked="${plan === housePlan}" data-plan="${plan}"`,
        title: PLAN_NAMES[plan],
        side: earliestText(earliest, household.age),
        text: `If you retire ${retiringWhen(result)}: ${gapText(result)}. ${lastsText(result, household.end)}. Home equity at ${household.end}: ${equity}.`,
      });
    })
    .join('');
}

function delayText(delay) {
  if (delay === undefined) return '';
  if (delay === Infinity) return 'Past 80';
  return delay ? `+${yearCount(delay)}` : 'No change';
}

function showStorms() {
  const delays = new Map(getRisks().map(({ name, delay }) => [name, delay]));
  const longest = Math.max(1, ...[...delays.values()].filter(Number.isFinite));
  // The worst come first. Without delays, they stay in their usual order.
  const names = delays.size
    ? [...delays.keys()]
    : risksFor(analysis.household).map(({ name }) => name);
  byId('storm-list').innerHTML = names
    .map((name) => {
      const delay = delays.get(name);
      return pickHtml({
        attributes: `aria-pressed="${storm?.name === name}" data-storm="${name}"`,
        title: name,
        side: delayText(delay),
        bar: Math.min(1, (delay ?? 0) / longest),
      });
    })
    .join('');
}

function showSteps() {
  const steps = getSteps();
  const { title, note, empty } = stepsHeading(analysis);
  byId('steps-title').textContent = title;
  byId('steps-note').textContent = steps.length ? note : empty;
  byId('step-list').innerHTML = steps
    .map((step, index) =>
      step.change || step.housePlan
        ? pickHtml({
            attributes: `data-step="${index}"`,
            title: step.title,
            side: 'Try it',
            text: step.detail,
            bar: step.progress,
          })
        : `<div class="note"><b>${step.title}</b><br />${step.detail}</div>`,
    )
    .join('');
}

function showNotices() {
  byId('notices').innerHTML = findNotices(analysis)
    .map((text) => `<p class="note">${escapeHtml(text)}</p>`)
    .join('');
}

const SHOW_TAB = { house: showHouse, storms: showStorms, sooner: showSteps, numbers: showNotices };

/** Updates everything but the answer and the island. */
function showRest() {
  SHOW_TAB[openTabId]?.();
  byId('undo').disabled = !store.canUndo;
  byId('undo-idea').disabled = !store.canUndo;
  byId('example-note').hidden = !EXAMPLE_IDS.some((id) => !store.isFilledIn(id));
  if (card) showCard();
}

/** Updates the page after typing, leaving alone the box being typed in. */
function update() {
  clearTimeout(settleTimer);
  updateAnswer();
  syncForm(store);
  showRest();
  store.save();
}

/** Shows a change that may have touched any box. */
function refresh() {
  updateAnswer();
  syncForm(store, { force: true });
  showRest();
  store.save();
}

function settleSoon(work, wait) {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(work, wait);
}

// ---------- layout ----------

function layout() {
  // The form covers the island, and the keyboard would only squash it.
  if (!world || document.body.classList.contains('filling')) return;
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (phone.matches) {
    const dockTop = byId('dock').getBoundingClientRect().top;
    if (editor.isOpen) {
      area = { x: 0, y: 8, w: width, h: Math.max(120, dockTop - 16) };
    } else {
      const actions = byId('actions');
      const top = Math.min(byId('top').getBoundingClientRect().bottom - 4, height * 0.5);
      const bottom = (actions.hidden ? dockTop : actions.getBoundingClientRect().top) - 6;
      area = { x: 0, y: top, w: width, h: Math.max(120, bottom - top) };
    }
  } else {
    area = { x: 456, y: 20, w: width - 476, h: height - 40 };
  }
  world.resize(width, height, area);
}

function dockMode() {
  if (editor?.isOpen) return 'editor';
  if (card) return 'card';
  return walk === null ? 'tabs' : 'journey';
}

/** Shows the one set of controls that fits what's happening. */
function showDock() {
  const mode = dockMode();
  const isTabs = mode === 'tabs';
  const isOver = phone.matches && isTabs && openTabId !== 'plan';
  for (const id of ['editor', 'card', 'journey']) byId(id).hidden = mode !== id;
  byId('tabs').hidden = !isTabs;
  byId('actions').hidden = !isTabs || isOver;
  byId('sheet').hidden = !isTabs || !openTabId;
  byId('top').hidden = mode === 'editor';
  document.body.classList.toggle('reading', mode === 'card');
  document.body.classList.toggle('over', isOver);
  document.body.classList.toggle('filling', isOver && openTabId === 'numbers');
}

/** @param {string} id A tab, or nothing to close them where there's room to. */
function openTab(id) {
  openTabId = id || (phone.matches ? 'plan' : '');
  showDock();
  for (const panel of document.querySelectorAll('[data-tab]')) {
    panel.hidden = panel.dataset.tab !== openTabId;
  }
  for (const button of byId('tabs').children) {
    button.setAttribute('aria-expanded', button.dataset.open === openTabId);
  }
  byId('sheet').scrollTop = 0;
  byId('sheet-title').textContent = TABS.find((tab) => tab.id === openTabId)?.title ?? '';
  if (analysis) {
    if (openTabId === 'numbers') syncForm(store);
    showRest();
  }
  layout();
}

// ---------- the walk ----------

function showWalk() {
  const { age, balance, text } = walkInWords(shown, signs, walk);
  byId('walk-age').textContent = `Age ${age}`;
  byId('walk-money').textContent = balance;
  if (byId('walk-says').textContent !== text) byId('walk-says').textContent = text;
  const slider = byId('walk-slider');
  slider.value = walk;
  slider.setAttribute('aria-valuetext', `Age ${age}`);
  fillTrack(slider);
  const next = walk >= shown.scene.lastAge ? 'Walk again' : 'Keep walking';
  byId('play').textContent = world.isPlaying ? 'Pause' : next;
}

function startWalk() {
  const { firstAge, lastAge } = shown.scene;
  byId('walk-slider').min = firstAge;
  byId('walk-slider').max = lastAge;
  walk = firstAge;
  world.isPlaying = !isStill;
  world.walkTo(walk);
  showDock();
  showWalk();
  layout();
  focusOn(byId('play'));
}

function stopWalk() {
  walk = null;
  world.calm();
  world.isPlaying = false;
  world.walkTo(null);
  showDock();
  layout();
  focusOn(byId('walk'));
}

function toggleWalk() {
  if (!world.isPlaying && walk >= shown.scene.lastAge) walk = shown.scene.firstAge;
  world.isPlaying = !world.isPlaying;
  world.walkTo(walk);
  showWalk();
}

function walkOn(seconds) {
  const { retireAge, lastAge } = shown.scene;
  const isNearRetirement = Math.abs(walk - retireAge - 0.3) < 1;
  const speed = isNearRetirement ? WALK_SPEED.nearRetirement : WALK_SPEED.usual;
  walk = Math.min(lastAge, walk + seconds * speed);
  world.walkTo(walk);
  if (walk >= lastAge) {
    world.isPlaying = false;
    if (shown.result.shortAge === null) world.celebrate();
  }
  showWalk();
}

// ---------- tap something to learn why ----------

/** @param {{kind: string, index?: number}} target */
function openCard({ kind, index }) {
  if (kind === 'hiker') {
    if (walk === null && !card) openEditor();
    return;
  }
  if (walk !== null) world.isPlaying = false;
  card = kind === 'sign' ? { kind, topic: signs[index].topic } : { kind };
  showCard();
  showDock();
  layout();
  focusOn(byId('card-close'));
}

function closeCard() {
  card = null;
  choices = [];
  world.focus(null);
  showDock();
  if (walk !== null) showWalk();
  layout();
  focusOn(byId(walk === null ? 'walk' : 'play'));
}

function showCard() {
  const context = {
    analysis,
    plan: shown,
    storm,
    signs,
    getSteps,
    getComparison,
    explanation: phone.matches ? byId('says').textContent : '',
  };
  const ending = shown.result.shortAge === null ? 'end' : 'out';
  if (card.kind === 'end' || card.kind === 'out') card.kind = ending;
  let content = cardFor(card, context);
  if (!content && card.wasUsed) {
    // The change took this sign off the path, so show what it did to the plan, with Undo.
    card = { kind: ending, wasUsed: true };
    content = cardFor(card, context);
  }
  if (!content) {
    closeCard();
    return;
  }
  const { title, text, list, isPicker } = content;
  const index =
    card.kind === 'sign' ? signs.findIndex(({ topic }) => topic === card.topic) : undefined;
  world.focus({ kind: card.kind, index });
  choices = list;
  byId('card-title').textContent = title;
  byId('card-text').textContent = text;
  byId('card-undo').hidden = !card.wasUsed || !store.canUndo;
  byId('card-list').innerHTML = list
    .map((choice, i) =>
      pickHtml({
        attributes: `data-choice="${i}"${isPicker ? ` aria-pressed="${choice.isOn}"` : ''}`,
        title: choice.title,
        side: choice.side,
        text: choice.detail,
      }),
    )
    .join('');
}

function applyChange({ change = {}, housePlan, clear }) {
  store.remember();
  if (clear) store.clear(clear);
  if (housePlan) store.choosePlan(housePlan);
  for (const [id, value] of Object.entries(change)) store.fill(id, value);
  refresh();
}

/** @param {import('./cards.js').Choice} choice */
function takeChoice(choice) {
  if (choice.isOn) return;
  if (choice.open) {
    card = { ...choice.open };
    showCard();
    layout();
    return;
  }
  card.wasUsed = true;
  applyChange(choice);
  layout();
  focusOn(byId('card-undo'));
}

// ---------- the hiker ----------

function openEditor() {
  if (walk !== null || card) return;
  editor.open(shown.scene.couple);
  showDock();
  layout();
  focusOn(byId('done'));
}

function closeEditor() {
  editor.close();
  showDock();
  layout();
  focusOn(byId('hiker'));
}

// ---------- listening ----------

function setStorm(next) {
  storm = next;
  world?.setStorm(Boolean(storm));
  player.setStorm(Boolean(storm));
  updateAnswer();
  showRest();
  layout();
}

function choosePlan(housePlan) {
  if (housePlan !== store.housePlan) applyChange({ housePlan });
}

/** Takes in a value from something moving, and redraws at most once a frame. */
function moveSlider(id, value, source) {
  store.edit(id, value, source);
  byId(`${id}-out`).textContent = id === 'spend' ? dollars(value) : value;
  queuedFrame ||= requestAnimationFrame(() => {
    queuedFrame = 0;
    updateAnswer({ isInstant: true, moving: id });
  });
}

function finishMoving() {
  clearTimeout(settleTimer);
  cancelAnimationFrame(queuedFrame);
  queuedFrame = 0;
  updateAnswer({ isInstant: true });
  syncForm(store, { force: true });
  showRest();
  store.save();
}

function listenToSliders() {
  for (const id of ['retire', 'spend']) {
    const slider = byId(`${id}-slider`);
    slider.addEventListener('input', () => {
      moveSlider(id, Number(slider.value), slider.id);
      settleSoon(finishMoving, SETTLE_MS.slider);
    });
    slider.addEventListener('change', () => {
      store.endEdit();
      finishMoving();
    });
  }
  listenToDials((id, value) => {
    moveSlider(id, value, `${id}-press`);
    settleSoon(finishMoving, SETTLE_MS.button);
  });
}

function listenToForm() {
  const form = byId('fields');
  form.addEventListener('focusin', () => store.endEdit());
  form.addEventListener('input', ({ target: { id } }) => {
    if (!FIELDS[id]) return;
    const value = readBox(store, id, false);
    if (value === undefined) return;
    store.edit(id, value);
    settleSoon(update, SETTLE_MS.typing);
  });
  form.addEventListener('change', ({ target: { id } }) => {
    if (!FIELDS[id] || FIELDS[id].kind === 'choice') return;
    const value = readBox(store, id, true);
    if (value === undefined) return;
    store.edit(id, value);
    update();
  });
  makeBoxesEasyToFill();
  byId('undo').addEventListener('click', undo);
  byId('undo-idea').addEventListener('click', undo);
  byId('reset').addEventListener('click', () => {
    store.reset();
    refresh();
  });
}

function undo() {
  store.undo();
  refresh();
}

function listenToTabs() {
  byId('tabs').innerHTML = TABS.map(
    ({ id, name, icon }) => `
      <button data-open="${id}" aria-controls="sheet">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon}" /></svg>${name}
      </button>`,
  ).join('');
  byId('tabs').addEventListener('click', (event) => {
    const id = tappedValue(event, 'open');
    if (id) openTab(id === openTabId ? '' : id);
  });
  byId('house-list').addEventListener('click', (event) => {
    const plan = tappedValue(event, 'plan');
    if (!plan) return;
    choosePlan(plan);
    focusOn(byId('house-list').querySelector('[aria-checked=true]'));
  });
  byId('storm-list').addEventListener('click', (event) => {
    const name = tappedValue(event, 'storm');
    if (!name) return;
    const isOn = storm?.name === name;
    setStorm(isOn ? null : risksFor(analysis.household).find((risk) => risk.name === name));
    focusOn(byId('storm-list').querySelector(`[data-storm="${name}"]`));
  });
  byId('step-list').addEventListener('click', (event) => {
    const step = getSteps()[tappedValue(event, 'step')];
    if (step) applyChange(step);
  });
  byId('sheet-close').addEventListener('click', () => openTab('plan'));
  listenToSwipe(byId('sheet-head'), () => openTab('plan'));
}

/** Swiping the top of a sheet down puts it away. */
function listenToSwipe(handle, onSwipe) {
  let startY = null;
  handle.addEventListener('pointerdown', ({ clientY, pointerId, target }) => {
    startY = target.closest('button') ? null : clientY;
    if (startY !== null) handle.setPointerCapture(pointerId);
  });
  handle.addEventListener('pointerup', ({ clientY }) => {
    if (startY !== null && clientY - startY > SWIPE_PX) onSwipe();
    startY = null;
  });
}

function listenToIsland() {
  world.onTap = openCard;
  byId('walk').addEventListener('click', startWalk);
  byId('stop').addEventListener('click', stopWalk);
  byId('play').addEventListener('click', toggleWalk);
  byId('walk-slider').addEventListener('input', ({ target }) => {
    world.isPlaying = false;
    walk = Number(target.value);
    world.walkTo(walk);
    showWalk();
  });
  byId('why').addEventListener('click', () => openCard({ kind: 'flag' }));
  byId('hiker').addEventListener('click', openEditor);
  byId('done').addEventListener('click', closeEditor);
  byId('labels').addEventListener('click', ({ target }) => {
    const label = target.closest('button');
    if (label) openCard(label.target);
  });
  byId('card-close').addEventListener('click', closeCard);
  byId('card-list').addEventListener('click', (event) => {
    const choice = choices[tappedValue(event, 'choice')];
    if (choice) takeChoice(choice);
  });
  byId('card-undo').addEventListener('click', () => {
    card.wasUsed = false;
    undo();
    layout();
    if (card) focusOn(byId('card-close'));
  });
  window.addEventListener('keydown', ({ key }) => {
    if (key === 'Escape' && card) closeCard();
  });
}

function listenToPage() {
  byId('earliest').addEventListener('click', () => applyChange({ clear: 'retire' }));
  byId('clear').addEventListener('click', () => setStorm(null));
  for (const button of document.querySelectorAll('[data-about]')) {
    button.addEventListener('click', () => byId('about').showModal());
  }
  window.addEventListener('resize', layout);
  // The text up top grows and shrinks with the answer, so make room for it each time.
  const observer = new ResizeObserver(layout);
  for (const id of ['top', 'actions', 'dock']) observer.observe(byId(id));
  phone.addEventListener('change', () => {
    world?.setSimple(phone.matches);
    updateAnswer();
    openTab(openTabId || 'plan');
  });
  document.fonts?.ready.then(() => {
    updateLabels();
    layout();
  });
}

// ---------- drawing ----------

function placeLabels() {
  const isCovered = phone.matches && openTabId !== 'plan' && walk === null;
  byId('labels').hidden = editor.isOpen || Boolean(entrance?.isPlaying);
  if (card || isCovered) labels.hideAll();
  else labels.place(world.anchors(analysis.earliest), { area, plan: shown, walk });
}

let wasDark = null;
let lastSky = '';
function matchPageToSky() {
  const { isDark, skyColor } = world;
  if (isDark !== wasDark) document.body.classList.toggle('dark', isDark);
  if (skyColor !== lastSky) document.body.style.setProperty('--sky', skyColor);
  wasDark = isDark;
  lastSky = skyColor;
}

function drawFrame(seconds) {
  if (walk !== null && world.isPlaying) walkOn(seconds);
  world.step(seconds);
  world.draw();
  entrance?.update();
  placeLabels();
  matchPageToSky();
}

let lastTick = 0;
/** Set once this device has shown it needs the simple look next time, or it isn't in question. */
let isMarkedSlow = false;
let isFullLook = false;
function tick(now) {
  requestAnimationFrame(tick);
  const seconds = Math.min(0.5, (now - lastTick) / 1_000);
  lastTick = now;
  keepScreenOn(Boolean(entrance?.isPlaying || world.isPlaying));
  if (document.body.classList.contains('filling') || !world.needsFrame) return;
  drawFrame(Math.min(seconds, 0.06));
  world.watchSpeed(seconds);
  if (world.isStruggling && !isMarkedSlow) {
    isMarkedSlow = true;
    rememberSlow(browserStorage(), Date.now());
  }
}

// ---------- starting ----------

const isSmallScreen = () => Math.min(window.innerWidth, window.innerHeight) < 700;

/** Makes the island, or nothing where the browser can't draw 3D. The numbers work either way. */
function makeWorld(finish = null) {
  try {
    return createWorld(byId('view'), { still: isStill, small: isSmallScreen(), finish });
  } catch (error) {
    console.warn(error);
    return null;
  }
}

/** The photos for the full look, or nothing if they don't come in time. */
const getPhotos = () =>
  Promise.race([
    loadFinish({ isSmall: isSmallScreen() }),
    new Promise((resolve) => {
      setTimeout(resolve, PHOTOS_WAIT_MS, null);
    }),
  ]).catch(() => null);

/** Draws the island a few times behind the loading screen, to see if this device can keep up. */
function keepsUp(candidate) {
  const { innerWidth: width, innerHeight: height } = window;
  candidate.setLooks(FIRST_LOOKS);
  candidate.setPlan(shown.scene);
  candidate.resize(width, height, { x: 0, y: 0, w: width, h: height });
  candidate.warmUp();
  return candidate.timeFrame(FRAME_LIMIT_MS) <= FRAME_LIMIT_MS;
}

/** The full look where it runs smoothly, and the simple one everywhere else. */
async function chooseWorld() {
  const { search } = window.location;
  const storage = browserStorage();
  const settled = settledLook({ storage, search, now: Date.now() });
  if (settled === 'simple') return makeWorld();
  const photos = await getPhotos();
  const full = photos && makeWorld(photos);
  if (full && (settled || keepsUp(full))) {
    isMarkedSlow = Boolean(settled);
    isFullLook = true;
    return full;
  }
  if (full) {
    rememberSlow(storage, Date.now());
    full.dispose();
    // A canvas can't be handed from one drawing to another.
    byId('view').replaceWith(byId('view').cloneNode());
  }
  return makeWorld();
}

/** The switch between the two looks. The island has to be built again, so it loads the page anew. */
function offerOtherLook() {
  const button = byId('look');
  button.textContent = isFullLook ? 'Old look' : 'New look';
  button.setAttribute('aria-label', `Switch to the ${isFullLook ? 'old' : 'new'} look`);
  button.hidden = false;
  button.addEventListener('click', () => {
    pickLook(browserStorage(), isFullLook ? 'simple' : 'full');
    const address = new URL(window.location.href);
    // Said in the address too, for browsers that won't store it.
    address.searchParams.set('look', isFullLook ? 'simple' : 'full');
    window.location.replace(address);
  });
}

function startIsland() {
  world.setSimple(phone.matches);
  editor = new Editor(world, browserStorage());
  listenToIsland();
  offerOtherLook();
}

/** People who asked for less motion go straight to the island. */
function startEntrance(page) {
  if (isStill) return;
  entrance = new Entrance({
    world,
    player,
    storage: browserStorage(),
    getTour: () =>
      tourLines({ lasts: shown.result.shortAge === null, ownsHome: analysis.ownsHome }),
    onEnd: layout,
  });
  byId('replay-entrance').hidden = false;
  byId('replay-entrance').addEventListener('click', () => {
    setStorm(null);
    entrance.replay();
  });
  entrance.start(page);
}

/** The picture of the main page that "See it in 3D" leaves, if that's how they got here. */
async function cameFromPage() {
  const picture = takePicture();
  if (!picture) return undefined;
  const image = new Image();
  image.src = picture;
  try {
    await image.decode();
    return image;
  } catch {
    return undefined;
  }
}

/** Fonts change the signs, so it's best to have them first, but not to wait long. */
const fontsReady = () =>
  Promise.race([
    document.fonts?.ready,
    new Promise((resolve) => {
      setTimeout(resolve, FONTS_WAIT_MS);
    }),
  ]);

async function startDrawing() {
  layout();
  const [page] = await Promise.all([cameFromPage(), fontsReady()]);
  world.setSigns(signs);
  world.step(0);
  world.warmUp();
  startEntrance(page);
  requestAnimationFrame((now) => {
    lastTick = now;
    tick(now);
    byId('loading').classList.add('done');
  });
}

function showWithoutIsland() {
  // There's no gate to wait at.
  player.stopFanfare();
  document.documentElement.classList.remove('from-page');
  byId('loading').textContent = 'This browser can’t draw 3D. The numbers still work.';
  byId('loading').classList.add('failed');
  byId('walk').hidden = true;
  byId('why').hidden = true;
}

async function start() {
  buildForm();
  player = createPlayer(browserStorage());
  // The gate has only the sea and a hum, so the tune shouldn't start while the island loads.
  const isFromPage = document.documentElement.classList.contains('from-page');
  if (!isStill && (isFromPage || !hasEntered(browserStorage()))) player.waitAtGate();
  store.load();
  listenToTabs();
  listenToSliders();
  listenToForm();
  listenToPage();
  openTab('plan');
  refresh();
  world = await chooseWorld();
  if (!world) {
    showWithoutIsland();
    return;
  }
  startIsland();
  refresh();
  startDrawing();
}

start();
