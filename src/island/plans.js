import { withReturns } from '../analysis.js';
import { LATEST_RETIREMENT_AGE } from '../engine/constants.js';
import { mortgageAfter } from '../engine/home.js';
import { earliestAge, moneyLasts, runPlan } from '../engine/plan.js';

/** @typedef {import('../analysis.js').Analysis} Analysis */
/** @typedef {import('../analysis.js').Risk} Risk */

/**
 * The plan drawn on the island: the person's own, or theirs with something going wrong.
 *
 * @param {Analysis} analysis
 * @param {Risk|null} storm
 */
export function planOnIsland(analysis, storm) {
  const { housePlan, ownsHome } = analysis;
  const household = storm
    ? { ...analysis.household, ...storm.change(analysis.household) }
    : analysis.household;
  const result = storm ? runPlan(household, housePlan) : analysis.result;
  return {
    household,
    result,
    scene: {
      firstAge: household.age,
      lastAge: Math.max(household.end, household.age + 1),
      retireAge: result.retireAge,
      need: result.need,
      have: result.have,
      gap: result.gap,
      shortAge: result.shortAge,
      points: result.years.map(({ age, balance }) => ({ age, balance })),
      house: ownsHome ? housePlan : 'rent',
      couple: household.status === 'm',
    },
  };
}

/** @typedef {ReturnType<typeof planOnIsland>} IslandPlan */

/** The age the mortgage is paid off, if that happens before the home is sold. */
function mortgageFreeAge(household, retireAge, { ownsHome, housePlan }) {
  const { age, end, mbal, sell, sellAuto } = household;
  if (!ownsHome || mbal <= 0) return null;
  const plannedSale = sellAuto ? retireAge : Math.max(sell, age);
  const soldAt = housePlan === 'keep' ? Infinity : plannedSale;
  for (let years = 1; years <= end - age && age + years < soldAt; years += 1) {
    if (mortgageAfter(household, years).balance <= 0) return age + years;
  }
  return null;
}

/**
 * Moments worth a signpost on the path, in order of age.
 *
 * @param {IslandPlan} plan
 * @param {Analysis} analysis
 */
export function milestones({ household, result: { retireAge } }, analysis) {
  const { age: firstAge, end, ss, claim, pension, penage, part, partend } = household;
  const list = [];
  const add = (age, topic, title, note, say) => {
    if (age > firstAge && age <= end) list.push({ age, topic, title, note, say });
  };
  if (retireAge < 60) {
    add(
      59.5,
      'penalty',
      '59½',
      'No early penalty',
      'From 59½ there’s no penalty for using retirement savings.',
    );
  }
  add(65, 'medicare', '65', 'Medicare starts', 'Medicare starts at 65.');
  if (ss > 0 && claim !== 'now' && Number(claim) >= retireAge) {
    add(Number(claim), 'benefits', claim, 'Social Security', `Social Security starts at ${claim}.`);
  }
  if (pension > 0 && penage >= retireAge) {
    add(penage, 'pension', String(penage), 'Pension starts', `The pension starts at ${penage}.`);
  }
  if (part > 0 && partend > retireAge) {
    add(partend, 'part', String(partend), 'Part-time ends', `Part-time work ends at ${partend}.`);
  }
  const paidOff = mortgageFreeAge(household, retireAge, analysis);
  if (paidOff !== null) {
    add(
      paidOff,
      'mortgage',
      String(paidOff),
      'Mortgage paid off',
      `The mortgage is paid off by ${paidOff}.`,
    );
  }
  return list.sort((a, b) => a.age - b.age);
}

/**
 * A quicker analysis for while one slider is moving. It keeps what can't have changed, and
 * `analyze` runs in full once the slider stops.
 *
 * @param {Analysis} analysis
 * @param {'retire'|'spend'} id
 * @param {number} value
 * @param {{needsSaferAge?: boolean}} [options] The safer age is slow, and only some screens show it.
 */
export function analyzeMoving(analysis, id, value, { needsSaferAge = true } = {}) {
  const { housePlan } = analysis;
  const household = { ...analysis.household, [id]: value };
  let { earliest, saferAge, picksEarliest } = analysis;
  if (id === 'retire') {
    picksEarliest = false;
  } else {
    earliest = earliestAge(household, housePlan);
    if (picksEarliest) {
      const fallback = Math.min(LATEST_RETIREMENT_AGE, household.end - 1);
      household.retire = earliest ?? Math.max(household.age, fallback);
      if (needsSaferAge) saferAge = earliestAge(withReturns(household, -1), housePlan);
    }
  }
  if (household.sellAuto) household.sell = Math.max(household.retire, household.age);
  return {
    ...analysis,
    household,
    earliest,
    saferAge,
    picksEarliest,
    canRetireNow: earliest === household.age,
    result: runPlan(household, housePlan),
    // Only the sign of this gap is used while a slider moves.
    ifReturnsLower: { gap: moneyLasts(withReturns(household, -1), housePlan) ? 1 : -1 },
  };
}
