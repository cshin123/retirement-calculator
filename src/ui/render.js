import { measureRisks, saleSteps } from '../analysis.js';
import { ASSUMPTIONS, EXAMPLE_IDS } from '../fields.js';
import { dollars, escapeHtml, roundForDisplay, shortDollars, yearCount } from '../format.js';
import { findNotices } from '../notices.js';
import {
  assumptionsInWords,
  compareInWords,
  earliestText,
  gapText,
  headline,
  lastsText,
  PLAN_NAMES,
  QUESTIONS_TO_SEND,
  retiringWhen,
  stepsHeading,
  targetDetail,
} from '../wording.js';
import { byId } from './dom.js';
import { miniHillSvg } from './hill.js';

/** @typedef {import('../analysis.js').Analysis} Analysis */
/** @typedef {import('../analysis.js').PlanComparison} PlanComparison */

const setText = (id, text) => {
  byId(id).textContent = text;
};
const percent = (share) => `${Math.max(0, Math.min(1, share)) * 100}%`;

/** The two amounts next to the answer. These count along with the hill. */
export function renderAmounts({ need, have }) {
  setText('target', dollars(roundForDisplay(need)));
  setText('projected', dollars(roundForDisplay(have)));
}

/** Everything above the boxes. Quick enough to run while a slider moves. */
export function renderAnswer(/** @type {Analysis} */ analysis, store) {
  const { household, result, picksEarliest, ownsHome, housePlan } = analysis;
  const { label, answer, explanation } = headline(analysis);
  setText('answer-label', label);
  setText('answer', answer);
  setText('answer-detail', explanation);
  setText(
    'target-label',
    result.yearsToRetirement ? `Your number at ${result.retireAge}` : 'Your number now',
  );
  setText('projected-label', result.yearsToRetirement ? 'You’re on track for' : 'You have');
  setText('target-detail', targetDetail(analysis));
  setText('assumptions-summary', assumptionsInWords(analysis));
  byId('reset-assumptions').hidden = !ASSUMPTIONS.some(({ id }) => store.isFilledIn(id));

  const left = EXAMPLE_IDS.filter((id) => !store.isFilledIn(id)).length;
  byId('start-guide').hidden = left === 0;
  setText(
    'start-guide',
    left === EXAMPLE_IDS.length
      ? 'Example shown. Use your numbers'
      : `${left} left to fill in. Tap to finish`,
  );
  byId('use-earliest').hidden = picksEarliest;

  const retire = byId('retire-slider');
  retire.min = household.age;
  retire.max = Math.max(75, household.age + 6, result.retireAge);
  retire.value = result.retireAge;
  setText('retire-slider-value', result.retireAge);

  const spend = byId('spend-slider');
  if (document.activeElement !== spend) {
    spend.max = Math.max(8_000, Math.ceil((household.spend * 1.8) / 1_000) * 1_000);
  }
  spend.value = household.spend;
  spend.setAttribute('aria-valuetext', dollars(household.spend));
  setText('spend-slider-value', dollars(household.spend));

  byId('plan-switch-group').hidden = !ownsHome;
  for (const button of byId('plan-switch').children) {
    const isChosen = button.dataset.plan === housePlan;
    button.setAttribute('aria-checked', isChosen);
    button.tabIndex = isChosen ? 0 : -1;
  }
}

/** @param {import('../suggestions.js').Suggestion[]} steps */
export function renderSteps(/** @type {Analysis} */ analysis, steps) {
  const { title, note, empty } = stepsHeading(analysis);
  setText('steps-title', title);
  setText('steps-note', note);
  byId('steps').innerHTML =
    steps
      .map((step, index) => {
        const bar = step.progress
          ? `<div class="meter"><i style="width:${percent(step.progress)}"></i></div>`
          : '';
        const button =
          step.change || step.housePlan
            ? `<button class="button" data-step="${index}" aria-label="Try it: ${step.title}">Try it</button>`
            : '';
        return `<div class="step"><b>${step.title}</b><p>${step.detail}</p>${bar}${button}</div>`;
      })
      .join('') || `<p>${empty}</p>`;
}

function planCardHtml({ plan, result, earliest }, { household, housePlan }, highest) {
  const isChosen = plan === housePlan;
  const rows = [
    [`If you retire ${retiringWhen(result)}`, gapText(result)],
    ['Money', lastsText(result, household.end)],
    [
      `Home equity at ${household.end}`,
      shortDollars(roundForDisplay(Math.max(0, result.homeEquity))),
    ],
  ];
  return `<button role="radio" data-plan="${plan}" aria-checked="${isChosen}" tabindex="${isChosen ? 0 : -1}">
    <div class="plan-text">
      <h3>${PLAN_NAMES[plan]}${isChosen ? ' <small>Using this</small>' : ''}</h3>
      <div class="plan-age">${earliestText(earliest, household.age)}</div>
      ${rows.map(([name, value]) => `<span class="plan-row"><span>${name}</span><b>${value}</b></span>`).join('')}
    </div>
    ${miniHillSvg(result.years, highest)}
  </button>`;
}

function saleStepHtml({ name, amount, left, isTotal }, price) {
  const start = isTotal ? 0 : Math.max(0, left);
  const end = isTotal ? Math.max(0, amount) : Math.max(0, left - amount);
  const width = Math.min(1, end / price) - Math.min(1, start / price);
  return `<div class="${isTotal ? 'total' : ''}">
    <span>${name}</span><b>${dollars(amount)}</b>
    <div class="track"><i style="left:${percent(start / price)};width:${percent(width)}"></i></div>
  </div>`;
}

export function renderHouse(
  /** @type {Analysis} */ analysis,
  /** @type {PlanComparison} */ comparison,
) {
  const { household, ownsHome } = analysis;
  byId('house').hidden = !ownsHome;
  if (!ownsHome) return;

  const balances = comparison.flatMap(({ result }) => result.years.map((year) => year.balance));
  const highest = Math.max(1, ...balances);
  setText('plan-summary', compareInWords(comparison, household.age));
  byId('plan-cards').innerHTML = comparison
    .map((entry) => planCardHtml(entry, analysis, highest))
    .join('');

  const steps = saleSteps(comparison);
  const price = Math.max(1, steps[0].amount);
  setText('sale-title', `Where the money goes if you sell at ${household.sell}`);
  byId('sale-steps').innerHTML = steps.map((step) => saleStepHtml(step, price)).join('');
}

export function renderNotices(/** @type {Analysis} */ analysis) {
  const notices = findNotices(analysis);
  byId('notices').hidden = notices.length === 0;
  byId('notices').innerHTML = notices.map((text) => `<p>${escapeHtml(text)}</p>`).join('');
}

function delayText(delay) {
  if (delay === Infinity) return 'Past 80';
  return delay ? `+${yearCount(delay)}` : 'No change';
}

export function renderRisks(/** @type {Analysis} */ analysis) {
  const risks = measureRisks(analysis);
  const longest = Math.max(1, ...risks.map((risk) => risk.delay).filter(Number.isFinite));
  byId('risks').innerHTML =
    risks
      .map(
        ({ name, delay }) => `<div class="risk">
          <span>${name}</span>
          <span class="track"><i style="width:${percent(delay / longest)}"></i></span>
          <b>${delayText(delay)}</b>
        </div>`,
      )
      .join('') || '<p>Once some age works, this shows what could push it back.</p>';
}

export function renderYears(/** @type {Analysis} */ { result }) {
  byId('year-rows').innerHTML = result.years
    .map((year) => {
      const rest = year.working
        ? '<td colspan="3">Still working</td>'
        : [year.moneyOut, year.taxes, year.income].map((n) => `<td>${dollars(n)}</td>`).join('');
      return `<tr><td>${year.age}</td><td>${dollars(year.balance)}</td>${rest}</tr>`;
    })
    .join('');
}

export function renderSummaryBar(/** @type {Analysis} */ { earliest, canRetireNow, result }) {
  let soonest = `Age ${earliest}`;
  if (canRetireNow) soonest = 'Now';
  if (earliest === null) soonest = 'Not by 80';
  const items = [
    ['Soonest', soonest],
    [`Needed at ${result.retireAge}`, shortDollars(roundForDisplay(result.need))],
    ['On track for', shortDollars(roundForDisplay(result.have))],
  ];
  byId('summary-bar').innerHTML = items
    .map(([name, value]) => `<span>${name}<b>${value}</b></span>`)
    .join('');
}

export function renderQuestions() {
  byId('questions').innerHTML = QUESTIONS_TO_SEND.map((text) => `<li>${text}</li>`).join('');
}
