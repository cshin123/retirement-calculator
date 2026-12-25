/** Things worth pointing out about the numbers someone has typed in. */
import { EARNINGS_TEST, FULL_RETIREMENT_AGE, LIMITS } from './engine/constants.js';
import { dollars, roundToThousand } from './format.js';
import { retiringWhen } from './wording.js';

const EARLIEST_CLAIMING_AGE = 62;
const PENALTY_WORTH_SHOWING = 1_000;

const isWaitingToClaim = (household) => household.claim !== 'now';

function retiringInThePast({ household, picksEarliest }) {
  if (picksEarliest || household.retire >= household.age) return null;
  return 'Your retirement age is before your current age, so this treats you as retiring now.';
}

function planTooShort({ household: { end, retire, age } }) {
  if (end > Math.max(retire, age)) return null;
  return '“Plan to age” needs to be later than the retirement age.';
}

function overRothLimit({ household: { age, status, rothc } }) {
  const limit = (age >= 50 ? LIMITS.iraFrom50 : LIMITS.ira) * (status === 'm' ? 2 : 1);
  if (rothc * 12 <= limit) return null;
  return (
    `Saving ${dollars(rothc * 12)} a year in a Roth is above the 2027 Roth IRA limit of ` +
    `${dollars(limit)}. That’s fine only if part of it goes into a Roth 401(k).`
  );
}

function mortgageNeverFalls({ household: { mbal, mpay, rate } }) {
  if (mbal === 0 || mpay > (mbal * rate) / 1200) return null;
  return (
    'The mortgage payment doesn’t cover the interest, so the balance never falls. ' +
    'Check the payment and rate.'
  );
}

function earlyPenalties({ result }) {
  if (result.penalties < PENALTY_WORTH_SHOWING) return null;
  return (
    `Retiring ${retiringWhen(result)} means about ${dollars(roundToThousand(result.penalties))} ` +
    'in early withdrawal penalties, already counted here. More savings outside the 401(k), or a ' +
    '72(t) plan, could avoid it.'
  );
}

function smallerBenefit({ household, result }) {
  if (household.ss === 0 || result.benefitShareKept >= 0.995) return null;
  if (result.benefitShareKept === 0) {
    return 'Social Security takes about 10 years of work to qualify, so none is counted here.';
  }
  const cut = Math.round((1 - result.benefitShareKept) * 100);
  return (
    `Stopping work ${retiringWhen(result)} lowers your Social Security estimate by about ` +
    `${cut}%, already counted here.`
  );
}

function tooYoungToClaim({ household }) {
  if (isWaitingToClaim(household) || household.age >= EARLIEST_CLAIMING_AGE) return null;
  return 'Social Security retirement benefits can’t start before 62.';
}

function pastClaimingAge({ household }) {
  if (!isWaitingToClaim(household) || Number(household.claim) >= household.age) return null;
  return (
    `You’re past ${household.claim}, the age set for starting Social Security. Under “Make it ` +
    'more exact”, pick a later age or “Already on it”.'
  );
}

function claimingWhileWorking({ household }) {
  const claimAge = Number(household.claim);
  const isAffected =
    isWaitingToClaim(household) &&
    household.ss > 0 &&
    claimAge < FULL_RETIREMENT_AGE &&
    claimAge < household.retire;
  if (!isAffected) return null;
  return (
    'Taking Social Security while still working before full retirement age can hold back part ' +
    `of the checks above ${dollars(EARNINGS_TEST)} of pay in 2027.`
  );
}

const CHECKS = [
  retiringInThePast,
  planTooShort,
  overRothLimit,
  mortgageNeverFalls,
  earlyPenalties,
  smallerBenefit,
  tooYoungToClaim,
  pastClaimingAge,
  claimingWhileWorking,
];

/**
 * @param {import('./analysis.js').Analysis} analysis
 * @returns {string[]}
 */
export const findNotices = (analysis) =>
  CHECKS.map((check) => check(analysis)).filter((notice) => notice !== null);
