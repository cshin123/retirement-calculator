import { MEDICARE_AGE, PREMIUM_CURVE, PREMIUM_CURVE_FIRST_AGE } from './constants.js';

/** Age that the "before 65" health cost is quoted for. */
const QUOTED_AGE = 60;

const premiumRatio = (age) => {
  const last = PREMIUM_CURVE.length - 1;
  return PREMIUM_CURVE[Math.max(0, Math.min(last, age - PREMIUM_CURVE_FIRST_AGE))];
};

/** Marketplace premium at an age, compared with age 60. */
export const premiumComparedWith60 = (age) => premiumRatio(age) / premiumRatio(QUOTED_AGE);

/**
 * Yearly health cost for the household at an age, in today's dollars.
 *
 * @param {import('./types.js').Household} household
 * @param {number} age
 */
export function yearlyHealthCost(household, age) {
  const { h1, h2, hx, status, stress = {} } = household;
  const people = status === 'm' ? 2 : 1;
  const monthly =
    age < MEDICARE_AGE ? h1 * premiumComparedWith60(age) * (stress.earlyHealthFactor ?? 1) : h2;
  return monthly * 12 * people * (1 + hx / 100) ** (age - household.age);
}
