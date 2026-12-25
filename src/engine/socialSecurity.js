import {
  BEND_POINTS,
  CLAIMING_FACTOR,
  COUNTED_WORK_YEARS,
  FULL_RETIREMENT_AGE,
  MINIMUM_WORK_YEARS,
  REPLACEMENT_RATES,
} from './constants.js';

const [FIRST_BEND, SECOND_BEND] = BEND_POINTS;
const [LOW_RATE, MIDDLE_RATE, HIGH_RATE] = REPLACEMENT_RATES;
const BENEFIT_AT_FIRST = LOW_RATE * FIRST_BEND;
const BENEFIT_AT_SECOND = BENEFIT_AT_FIRST + MIDDLE_RATE * (SECOND_BEND - FIRST_BEND);

/** Monthly benefit at full retirement age for average monthly earnings. */
export function benefitFromEarnings(earnings) {
  if (earnings <= FIRST_BEND) return LOW_RATE * earnings;
  if (earnings <= SECOND_BEND) return BENEFIT_AT_FIRST + MIDDLE_RATE * (earnings - FIRST_BEND);
  return BENEFIT_AT_SECOND + HIGH_RATE * (earnings - SECOND_BEND);
}

/** The average monthly earnings behind a benefit: `benefitFromEarnings` in reverse. */
export function earningsFromBenefit(benefit) {
  if (benefit <= BENEFIT_AT_FIRST) return benefit / LOW_RATE;
  if (benefit <= BENEFIT_AT_SECOND) return FIRST_BEND + (benefit - BENEFIT_AT_FIRST) / MIDDLE_RATE;
  return SECOND_BEND + (benefit - BENEFIT_AT_SECOND) / HIGH_RATE;
}

/**
 * Share of the ssa.gov estimate that is left after retiring early.
 *
 * The estimate assumes work continues to 67. Stopping sooner leaves fewer of
 * the 35 counted years, so this scales the earnings behind the estimate and
 * runs the benefit formula again. For a couple, it assumes two equal earners.
 *
 * @param {import('./types.js').Household} household
 * @param {number} retireAge
 */
export function shareKeptAfterStopping(household, retireAge) {
  const { age, claim, ss, status, yrs } = household;
  if (claim === 'now' || !ss || age >= FULL_RETIREMENT_AGE) return 1;

  const worked = yrs + Math.max(0, retireAge - age);
  if (worked < MINIMUM_WORK_YEARS) return 0;

  const assumed = Math.min(COUNTED_WORK_YEARS, yrs + FULL_RETIREMENT_AGE - age);
  const share = Math.min(1, Math.min(COUNTED_WORK_YEARS, worked) / assumed);
  const perPerson = ss / (status === 'm' ? 2 : 1);
  return benefitFromEarnings(earningsFromBenefit(perPerson) * share) / perPerson;
}

/** Yearly household benefit once claimed, in today's dollars. */
export function yearlyBenefit(household, retireAge) {
  const factor = household.claim === 'now' ? 1 : CLAIMING_FACTOR[household.claim];
  return household.ss * 12 * factor * shareKeptAfterStopping(household, retireAge);
}
