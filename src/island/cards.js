import { comparePlans } from '../analysis.js';
import { yearlyHealthCost } from '../engine/health.js';
import { MEDICARE_AGE } from '../engine/constants.js';
import { earliestAge, runPlan } from '../engine/plan.js';
import { yearlyBenefit } from '../engine/socialSecurity.js';
import { dollars, roundForDisplay, shortDollars } from '../format.js';
import { waysToAdjust } from '../suggestions.js';
import { compareInWords, earliestText, gapText, PLAN_NAMES, retiringWhen } from '../wording.js';

/**
 * What was tapped: 'flag', 'ring', 'house', 'end', 'out', or a 'sign' with its topic.
 *
 * @typedef {{kind: string, topic?: string}} Target
 */

/**
 * Something to try from a card. It changes numbers, picks a house plan, clears a number, or
 * opens another card.
 *
 * @typedef {object} Choice
 * @property {string} title
 * @property {string} [side]
 * @property {string} [detail]
 * @property {object} [change]
 * @property {string} [housePlan]
 * @property {string} [clear]
 * @property {Target} [open]
 * @property {boolean} [isOn]
 */

/**
 * Everything a card draws on. The two functions are slow, so they run only if a card needs them.
 *
 * @typedef {object} CardContext
 * @property {import('../analysis.js').Analysis} analysis
 * @property {import('./plans.js').IslandPlan} plan The plan on the island, with any storm in it.
 * @property {import('../analysis.js').Risk|null} storm
 * @property {ReturnType<typeof import('./plans.js').milestones>} signs
 * @property {() => object[]} getSteps
 * @property {() => import('../analysis.js').PlanComparison} getComparison
 * @property {string} [explanation] Goes first on the flag's card, where the page has no room for it.
 */

const MOST_FIXES = 4;
const money = (amount) => dollars(roundForDisplay(amount));

/** A choice that shows what it would do, in a few words. */
function fix({ analysis, plan, storm }, title, change, detail = '') {
  const { housePlan, picksEarliest } = analysis;
  const household = { ...plan.household, ...change };
  const movesEarliest = picksEarliest && !storm && !('retire' in change);
  const side = movesEarliest
    ? earliestText(earliestAge(household, housePlan), household.age)
    : gapText(runPlan(household, housePlan));
  return { title, detail, change, side };
}

/** The suggestions for the plan on the island, storm included. */
function suggestions({ analysis, plan, storm, getSteps }) {
  let steps;
  if (storm) {
    const { household, result } = plan;
    const { housePlan, ownsHome } = analysis;
    const earliest = earliestAge(household, housePlan);
    const stormy = { household, result, housePlan, ownsHome, earliest };
    steps = waysToAdjust(stormy, comparePlans(stormy));
  } else {
    steps = getSteps();
  }
  return steps
    .filter(({ change, housePlan }) => change || housePlan)
    .slice(0, MOST_FIXES)
    .map((step) => ({ ...step, side: 'Try it' }));
}

function houseCard({ analysis, plan: { household }, getComparison }) {
  const { housePlan, ownsHome, picksEarliest } = analysis;
  if (!ownsHome) {
    const rent = dollars(household.hcost);
    return {
      title: 'You’re renting',
      text: `This plan counts ${rent} a month for rent. If you own a home, add it under Numbers.`,
      list: [],
    };
  }
  const comparison = getComparison();
  return {
    title: 'What happens to the house?',
    text: compareInWords(comparison, household.age),
    isPicker: true,
    list: comparison.map(({ plan, result, earliest }) => ({
      title: PLAN_NAMES[plan],
      housePlan: plan,
      isOn: plan === housePlan,
      side: picksEarliest ? earliestText(earliest, household.age) : gapText(result),
      detail: `Home equity at ${household.end}: ${shortDollars(roundForDisplay(Math.max(0, result.homeEquity)))}.`,
    })),
  };
}

function endCard(context) {
  const { household, result } = context.plan;
  const { shortAge, have, need } = result;
  const start = `Retiring ${retiringWhen(result)}, you’d have ${money(have)}`;
  if (shortAge === null) {
    return {
      title: `The money lasts to ${household.end}`,
      text: `${start} and need ${money(need)}. ${gapText(result)}.`,
      list: suggestions(context),
    };
  }
  return {
    title: `The money runs out at ${shortAge}`,
    text: `${start}, but lasting to ${household.end} takes ${money(need)}. That’s ${gapText(result)}. Here’s what would help.`,
    list: suggestions(context),
  };
}

function flagCard(context) {
  const { analysis, plan, signs, explanation = '' } = context;
  const { household, result } = plan;
  const { retireAge, have, years, yearsToRetirement } = result;
  const { earliest, picksEarliest } = analysis;
  const list = [];
  if (!picksEarliest && earliest !== null && earliest !== retireAge) {
    list.push({ title: `Go to the earliest that works, ${earliest}`, clear: 'retire' });
  }
  if (retireAge > household.age) {
    const retire = retireAge - 1;
    list.push(fix(context, `Retire a year sooner, at ${retire}`, { retire }));
  }
  if (retireAge < Math.min(95, household.end - 1)) {
    const retire = retireAge + 1;
    list.push(fix(context, `Work a year longer, to ${retire}`, { retire }));
  }
  for (const { note, title, topic } of signs) {
    list.push({ title: `${note} at ${title}`, open: { kind: 'sign', topic }, side: 'See why' });
  }
  const firstYear = years.find(({ age }) => age === retireAge);
  const comesIn = firstYear.income
    ? ` and ${money(firstYear.income)} comes in`
    : ', all from savings';
  const text = `${explanation} You’d have ${money(have)}. In the first year ${money(firstYear.moneyOut)} goes out${comesIn}.`;
  return {
    title: yearsToRetirement ? `Retirement day, at ${retireAge}` : 'Retirement day is now',
    text: text.trim(),
    list,
  };
}

function ringCard(context) {
  const { household, result } = context.plan;
  const { spend, end } = household;
  const list = [500, 250]
    .filter((less) => spend >= less)
    .map((less) => fix(context, `Spend ${dollars(less)} less a month`, { spend: spend - less }));
  list.push(fix(context, 'Spend $250 more a month', { spend: spend + 250 }));
  const ring =
    result.gap < 0
      ? 'The ring floats above the flag, as high as your savings need to be'
      : 'The ring circles the flag because you’d have enough';
  return {
    title: `You need ${money(result.need)}`,
    text: `${ring} when you retire ${retiringWhen(result)}. What you need covers ${dollars(spend)} a month of spending, plus housing, health and taxes, to ${end}.`,
    list,
  };
}

/** What each sign says when tapped. */
const SIGN_CARDS = {
  medicare(context) {
    const { household, result } = context.plan;
    if (result.retireAge >= MEDICARE_AGE) {
      const text =
        'Retiring at 65 or later means there’s no gap to cover with your own health insurance.';
      return { text, list: [] };
    }
    let cost = 0;
    for (let age = result.retireAge; age < MEDICARE_AGE; age += 1) {
      cost += yearlyHealthCost(household, age);
    }
    const part = household.part + 1_500;
    const partend = Math.max(MEDICARE_AGE, household.partend);
    const detail = `Earning ${dollars(part)} a month until ${partend}.`;
    return {
      text: `Until 65 you buy your own health insurance. Retiring ${retiringWhen(result)}, that’s about ${money(cost)} in all, already counted here.`,
      list: [
        fix(context, 'Retire at 65 instead', { retire: MEDICARE_AGE }),
        fix(context, 'Work part-time until then', { part, partend }, detail),
      ],
    };
  },
  benefits(context) {
    const { household, result } = context.plan;
    const monthly = yearlyBenefit(household, result.retireAge) / 12;
    return {
      text: `From ${household.claim} you’d get about ${money(monthly)} a month. Starting later makes each check bigger for life. Starting sooner makes it smaller.`,
      list: ['62', '67', '70']
        .filter((claim) => claim !== household.claim && Number(claim) >= household.age)
        .map((claim) => fix(context, `Start at ${claim}`, { claim })),
    };
  },
  penalty(context) {
    const { household, result } = context.plan;
    const cost =
      result.penalties >= 1_000
        ? `Retiring ${retiringWhen(result)} means about ${money(result.penalties)} in penalties, already counted here.`
        : 'This plan mostly avoids it by using penalty-free money first.';
    return {
      text: `Before 59½, most retirement savings cost an extra 10% to take out. ${cost}`,
      list: [
        fix(context, 'Retire at 60 instead', { retire: 60 }),
        fix(
          context,
          'Save $500 a month outside retirement accounts',
          { otherc: household.otherc + 500 },
          'You can use it any time without a penalty.',
        ),
      ],
    };
  },
  mortgage({ plan: { household } }) {
    return {
      text: `After this the ${dollars(household.mpay)} payment stops, and housing costs ${dollars(household.hcost)} a month for tax, insurance and upkeep.`,
      list: [{ title: 'See your choices for the house', open: { kind: 'house' } }],
    };
  },
  pension({ plan: { household } }) {
    return {
      text: `From ${household.penage} the pension adds ${dollars(household.pension)} a month, so less comes out of savings.`,
      list: [],
    };
  },
  part({ plan: { household } }) {
    return {
      text: `Until ${household.partend}, part-time work brings in ${dollars(household.part)} a month before tax. After that, savings and Social Security do the work.`,
      list: [],
    };
  },
};

function signCard(context, topic) {
  const sign = context.signs.find((s) => s.topic === topic);
  if (!sign) return null;
  return { title: `${sign.note} at ${sign.title}`, ...SIGN_CARDS[topic](context) };
}

const CARDS = { house: houseCard, end: endCard, out: endCard, flag: flagCard, ring: ringCard };

/**
 * The words and choices for something tapped on the island.
 *
 * @param {Target} target
 * @param {CardContext} context
 * @returns {{title: string, text: string, list: Choice[], isPicker?: boolean}|null}
 *   Nothing if the sign isn't on the path any more.
 */
export const cardFor = ({ kind, topic }, context) =>
  kind === 'sign' ? signCard(context, topic) : CARDS[kind](context);
