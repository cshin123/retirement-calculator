import { LATEST_RETIREMENT_AGE } from './engine/constants.js';
import { earliestAge, runPlan } from './engine/plan.js';
import { roundToThousand } from './format.js';

/** @typedef {import('./engine/types.js').Household} Household */
/** @typedef {import('./engine/types.js').HousePlan} HousePlan */

/** The household with investment returns a point or so better or worse. */
export const withReturns = (household, points) => ({
  ...household,
  pre: household.pre + points,
  post: household.post + points,
});

/**
 * Turns the boxes on the page into a household and works out the headline
 * answer. If no retirement age is filled in, it uses the earliest that works.
 *
 * @param {import('./store.js').Store} store
 */
export function analyze(store) {
  store.refreshGuesses();
  const ownsHome = store.values.home > 0;
  /** @type {HousePlan} */
  const housePlan = ownsHome ? store.housePlan : 'keep';
  const household = {
    ...store.values,
    sellAuto: !store.isFilledIn('sell'),
    // Renting now is the same as keeping a home that costs the rent.
    ...(ownsHome ? {} : { hcost: store.values.rent, mbal: 0, mpay: 0 }),
  };

  const earliest = earliestAge(household, housePlan);
  const picksEarliest = !store.isFilledIn('retire');
  if (picksEarliest) {
    const fallback = Math.min(LATEST_RETIREMENT_AGE, household.end - 1);
    household.retire = earliest ?? Math.max(household.age, fallback);
    store.suggest('retire', household.retire);
  }
  if (household.sellAuto) {
    household.sell = Math.max(household.retire, household.age);
    store.suggest('sell', household.sell);
  }

  const lower = withReturns(household, -1);
  return {
    household,
    housePlan,
    ownsHome,
    picksEarliest,
    earliest,
    canRetireNow: earliest === household.age,
    saferAge: earliestAge(lower, housePlan),
    result: runPlan(household, housePlan),
    ifReturnsLower: runPlan(lower, housePlan),
    ifReturnsHigher: runPlan(withReturns(household, 1), housePlan),
  };
}

/** @typedef {ReturnType<typeof analyze>} Analysis */

/**
 * Results for every house plan, with the earliest age for each.
 *
 * @param {Analysis} analysis
 */
export function comparePlans({ household, housePlan, ownsHome, result, earliest }) {
  /** @type {HousePlan[]} */
  const plans = ownsHome ? ['keep', 'down', 'rent'] : ['keep'];
  return plans.map((plan) =>
    plan === housePlan
      ? { plan, result, earliest }
      : { plan, result: runPlan(household, plan), earliest: earliestAge(household, plan) },
  );
}

/** @typedef {ReturnType<typeof comparePlans>} PlanComparison */

/**
 * Something that could go wrong.
 *
 * @typedef {object} Risk
 * @property {string} name
 * @property {(household: Household) => Partial<Household>} change
 * @property {(household: Household) => boolean} [applies] Left out if it always does.
 */

/** @type {Risk[]} */
export const RISKS = [
  {
    name: 'Social Security cut 22% from late 2032',
    change: () => ({ stress: { benefitCut: true } }),
    applies: ({ ss }) => ss > 0,
  },
  { name: 'Returns one point lower every year', change: (household) => withReturns(household, -1) },
  { name: 'Inflation one point higher every year', change: ({ infl }) => ({ infl: infl + 1 }) },
  { name: 'Three years of assisted living', change: () => ({ stress: { assistedLiving: true } }) },
  { name: 'Living five years longer than planned', change: ({ end }) => ({ end: end + 5 }) },
  {
    name: 'Health costs before 65 are 50% higher',
    change: () => ({ stress: { earlyHealthFactor: 1.5 } }),
    applies: ({ age }) => age < 65,
  },
];

export const risksFor = (household) =>
  RISKS.filter(({ applies }) => !applies || applies(household));

/** How many years later each risk makes retirement, worst first. */
export function measureRisks({ household, housePlan, earliest }) {
  if (earliest === null) return [];
  return risksFor(household)
    .map(({ name, change }) => {
      const later = earliestAge({ ...household, ...change(household) }, housePlan);
      return { name, delay: later === null ? Infinity : Math.max(0, later - earliest) };
    })
    .sort((a, b) => (a.delay === b.delay ? 0 : b.delay - a.delay));
}

/** Where the money goes if the home is sold, rounded so the steps add up. */
export function saleSteps(comparison) {
  const find = (plan) => comparison.find((entry) => entry.plan === plan).result;
  const { sale, cashFromHome } = find('rent');
  const price = roundToThousand(sale.price);
  const smallerHome = roundToThousand(cashFromHome - find('down').cashFromHome);

  const steps = [{ name: 'Sale price', amount: price, left: 0, isTotal: true }];
  let remaining = price;
  const subtract = (name, amount) => {
    remaining -= amount;
    steps.push({ name, amount: -amount, left: remaining, isTotal: false });
  };
  const total = (name) => steps.push({ name, amount: remaining, left: 0, isTotal: true });

  subtract('Selling and moving costs', roundToThousand(sale.costs));
  if (sale.payoff >= 500) subtract('Mortgage payoff', roundToThousand(sale.payoff));
  subtract('Estimated tax on the gain', roundToThousand(sale.tax));
  total('Cash you walk away with');
  subtract('Buying the smaller home', smallerHome);
  total(remaining >= 0 ? 'Left to invest if you buy smaller' : 'Extra needed from savings');
  return steps;
}
