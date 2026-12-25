import { LIMITS } from './engine/constants.js';
import { earliestAge, moneyLasts, runPlan } from './engine/plan.js';
import { dollars, roundForDisplay, shortfall, yearCount } from './format.js';

/**
 * A change the person can try with one tap.
 *
 * @typedef {object} Suggestion
 * @property {string} title
 * @property {string} detail
 * @property {Record<string, number|string>} [change] Boxes to fill in.
 * @property {import('./engine/types.js').HousePlan} [housePlan] Plan to switch to.
 * @property {number} [progress] Length of the bar, from 0 to 1.
 */

const PLAN_STEP = {
  keep: 'Keep the house',
  down: 'Sell and buy a smaller home',
  rent: 'Sell and rent',
};
const PART_TIME_PAY = 1_500;
const MOST_401K_SAVING = 20_000;
/** Saving more than this each month isn't offered as a step on its own. */
const REALISTIC_EXTRA_SAVING = 6_000;
/** Changes in the gap smaller than this aren't worth showing. */
const WORTH_SHOWING = 1_000;

const roundUp = (value, step) => Math.ceil(value / step - 1e-6) * step;

/** Smallest amount up to `max` that passes, or null if even `max` doesn't. */
function smallestThat(passes, max) {
  if (!passes(max)) return null;
  let low = 0;
  let high = max;
  for (let i = 0; i < 16; i++) {
    const middle = (low + high) / 2;
    if (passes(middle)) high = middle;
    else low = middle;
  }
  return high;
}

/**
 * Changes that bring the earliest retirement age closer, best first.
 *
 * @param {import('./analysis.js').Analysis} analysis
 * @returns {Suggestion[]}
 */
export function waysToRetireSooner({ household: h, housePlan, ownsHome, earliest }) {
  const candidates = [];
  const add = (title, detail, change, plan = housePlan) =>
    candidates.push({ title, detail, change, plan });

  for (const share of [0.9, 0.8]) {
    const spend = Math.round((h.spend * share) / 50) * 50;
    if (spend >= h.spend) continue;
    add(
      `Spend ${dollars(h.spend - spend)} less a month`,
      `That’s ${dollars(spend)} instead of ${dollars(h.spend)}.`,
      { spend },
    );
  }
  for (const extra of [500, 1_000]) {
    add(
      `Save ${dollars(extra)} more a month`,
      'In a regular account, so you can use it before 59½.',
      { otherc: h.otherc + extra },
    );
  }
  if (earliest === null || earliest < 70) {
    const partend = Math.max(65, h.partend);
    add('Work part-time at first', `Earning ${dollars(PART_TIME_PAY)} a month until ${partend}.`, {
      part: h.part + PART_TIME_PAY,
      partend,
    });
  }
  if (h.claim !== 'now' && h.ss > 0) {
    const claims = [
      ['62', 'Smaller checks, but sooner.'],
      ['70', 'Bigger checks for life.'],
    ];
    for (const [claim, detail] of claims) {
      if (Number(claim) < h.age || claim === h.claim) continue;
      add(`Start Social Security at ${claim}`, detail, { claim });
    }
  }
  if (ownsHome) {
    for (const plan of Object.keys(PLAN_STEP)) {
      if (plan === housePlan) continue;
      add(PLAN_STEP[plan], plan === 'keep' ? '' : 'Using the cash from the sale.', {}, plan);
    }
  }

  const helpful = candidates
    .map((step) => ({ ...step, age: earliestAge({ ...h, ...step.change }, step.plan) }))
    .filter(({ age }) => age !== null && (earliest === null || age < earliest))
    .map((step) => ({ ...step, yearsSooner: earliest === null ? 1 : earliest - step.age }))
    .sort((a, b) => b.yearsSooner - a.yearsSooner);
  const most = Math.max(1, ...helpful.map((step) => step.yearsSooner));

  return helpful.map(({ title, detail, change, plan, age, yearsSooner }) => {
    const result = age <= h.age ? 'Retire now' : `Retire at ${age}`;
    const gain = earliest === null ? '' : `, ${yearCount(yearsSooner)} sooner`;
    return {
      title,
      detail: `${result}${gain}. ${detail}`.trim(),
      ...(plan === housePlan ? { change } : { housePlan: plan }),
      progress: yearsSooner / most,
    };
  });
}

/** Ways to make a chosen age work when the money falls short. */
function waysToCloseGap({ household: h, housePlan, earliest, result }) {
  const { retireAge, yearsToRetirement } = result;
  const lastsWith = (change) => moneyLasts({ ...h, ...change }, housePlan);
  const steps = [];

  if (earliest !== null && earliest > retireAge) {
    steps.push({
      title: `Retire at ${earliest} instead of ${retireAge}`,
      detail: 'Closes the whole gap.',
      change: { retire: earliest },
      progress: 1,
    });
  } else {
    steps.push({
      title: 'Retire later',
      detail: 'Working longer doesn’t close the gap on its own.',
    });
  }

  const cut = smallestThat((less) => lastsWith({ spend: h.spend - less }), h.spend);
  if (cut === null) {
    steps.push({
      title: 'Spend less',
      detail: 'Cutting spending doesn’t close the gap on its own.',
    });
  } else {
    const less = roundUp(cut, 10);
    const spend = Math.max(0, Math.round(h.spend - less));
    steps.push({
      title: `Spend ${dollars(less)} less a month`,
      detail: `That’s ${dollars(spend)} instead of ${dollars(h.spend)}. Closes the whole gap.`,
      change: { spend },
      progress: 1,
    });
  }

  if (yearsToRetirement > 0) {
    const most = MOST_401K_SAVING - h.k401c;
    const extra = smallestThat((more) => lastsWith({ k401c: h.k401c + more }), most);
    if (extra !== null) {
      const more = roundUp(extra, 10);
      const monthlyLimit = (h.age >= 50 ? LIMITS.k401From50 : LIMITS.k401) / 12;
      if (more > REALISTIC_EXTRA_SAVING) {
        steps.push({
          title: 'Save more each month',
          detail:
            `It would take about ${dollars(more)} more a month until ${retireAge}, ` +
            'so pair this with something else.',
        });
      } else {
        const overLimit =
          h.k401c + more > monthlyLimit
            ? ' Some may have to go outside the 401(k), which has a yearly limit.'
            : '';
        steps.push({
          title: `Save ${dollars(more)} more a month`,
          detail: `Starting now, until ${retireAge}. Closes the whole gap.${overLimit}`,
          change: { k401c: Math.min(MOST_401K_SAVING, Math.round(h.k401c + more)) },
          progress: 1,
        });
      }
    }
  }
  return steps;
}

/** Ways to use the room when a chosen age already works. */
function waysToUseRoom({ household: h, housePlan, earliest, result }) {
  const steps = [];
  if (earliest !== null && earliest < result.retireAge) {
    steps.push({
      title: `Retire at ${earliest} instead of ${result.retireAge}`,
      detail: 'The money would still last.',
      change: { retire: earliest },
    });
  }
  const breaksAt = smallestThat(
    (more) => !moneyLasts({ ...h, spend: h.spend + more }, housePlan),
    200_000 - h.spend,
  );
  const extra = breaksAt === null ? 0 : Math.floor(breaksAt / 50) * 50;
  if (extra >= 50) {
    steps.push({
      title: `Spend ${dollars(extra)} more a month`,
      detail:
        `That’s ${dollars(h.spend + extra)} instead of ${dollars(h.spend)}, ` +
        'and the money would still last.',
      change: { spend: h.spend + extra },
    });
  }
  return steps;
}

/**
 * Changes to try for a chosen retirement age.
 *
 * @param {import('./analysis.js').Analysis} analysis
 * @param {import('./analysis.js').PlanComparison} comparison
 * @returns {Suggestion[]}
 */
export function waysToAdjust(analysis, comparison) {
  const { household: h, housePlan, result } = analysis;
  const isShort = result.gap < 0;
  const steps = isShort ? waysToCloseGap(analysis) : waysToUseRoom(analysis);

  const addIfBetter = (title, gap, action) => {
    const gain = gap - result.gap;
    if (gain <= WORTH_SHOWING) return;
    const gained = dollars(roundForDisplay(gain));
    const total = dollars(Math.max(1_000, shortfall(result)));
    let detail = `Adds ${gained} of cushion.`;
    if (isShort)
      detail = gap >= 0 ? 'Closes the whole gap.' : `Closes ${gained} of the ${total} gap.`;
    steps.push({
      title,
      detail,
      ...action,
      ...(isShort ? { progress: Math.min(1, gain / -result.gap) } : {}),
    });
  };

  if (h.claim !== 'now' && Number(h.claim) < 70 && h.ss > 0 && h.age <= 70) {
    const { gap } = runPlan({ ...h, claim: '70' }, housePlan);
    addIfBetter('Start Social Security at 70', gap, { change: { claim: '70' } });
  }
  for (const { plan, result: other } of comparison) {
    if (plan !== housePlan) addIfBetter(PLAN_STEP[plan], other.gap, { housePlan: plan });
  }
  return steps;
}
