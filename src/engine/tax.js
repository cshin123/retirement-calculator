import {
  BENEFIT_TAX_THRESHOLDS,
  CAPITAL_GAINS_20_START,
  FEDERAL_BRACKETS,
  HOME_GAIN_EXCLUSION,
  INVESTMENT_TAX_START,
  STANDARD_DEDUCTION,
} from './constants.js';

/** @param {'s'|'m'} status */
export const filingStatus = (status) => (status === 'm' ? 'married' : 'single');

/**
 * Part of a year's Social Security that counts as taxable income.
 *
 * @param {object} options
 * @param {'single'|'married'} options.filing
 * @param {number} options.otherIncome
 * @param {number} options.benefits
 * @param {number} [options.priceLevel] Prices compared with today. The
 *   thresholds never rise, so inflation shrinks them in today's dollars.
 */
export function taxableBenefits({ filing, otherIncome, benefits, priceLevel = 1 }) {
  const thresholds = BENEFIT_TAX_THRESHOLDS[filing];
  const half = thresholds.half / priceLevel;
  const most = thresholds.most / priceLevel;
  const combined = otherIncome + benefits / 2;

  if (combined <= half) return 0;
  if (combined <= most) return Math.min(0.5 * benefits, 0.5 * (combined - half));
  const lowerTier = Math.min(0.5 * (most - half), 0.5 * benefits);
  return Math.min(0.85 * benefits, 0.85 * (combined - most) + lowerTier);
}

/** Tax on taxable income, bracket by bracket. */
export function bracketTax(taxableIncome, brackets) {
  let tax = 0;
  let floor = 0;
  for (const [top, rate] of brackets) {
    if (taxableIncome <= floor) break;
    tax += (Math.min(taxableIncome, top) - floor) * rate;
    floor = top;
  }
  return tax;
}

/**
 * Federal and state income tax for one year. State tax is a flat rate that
 * leaves Social Security out.
 *
 * @param {object} options
 * @param {'single'|'married'} options.filing
 * @param {number} options.ordinaryIncome
 * @param {number} options.benefits
 * @param {number} options.age
 * @param {number} options.stateRate Percentage.
 * @param {number} [options.priceLevel]
 */
export function incomeTax({ filing, ordinaryIncome, benefits, age, stateRate, priceLevel = 1 }) {
  const deduction = STANDARD_DEDUCTION[filing];
  const allowed = deduction.base + (age >= 65 ? deduction.extraFrom65 : 0);
  const benefitsTaxed = taxableBenefits({
    filing,
    otherIncome: ordinaryIncome,
    benefits,
    priceLevel,
  });
  const taxable = Math.max(0, ordinaryIncome + benefitsTaxed - allowed);
  return bracketTax(taxable, FEDERAL_BRACKETS[filing]) + (ordinaryIncome * stateRate) / 100;
}

/**
 * Tax on selling a main home, in today's dollars.
 *
 * @param {object} options
 * @param {'single'|'married'} options.filing
 * @param {number} options.gain Gain in the dollars of the year of sale.
 * @param {number} options.stateRate Percentage.
 * @param {number} options.priceLevel
 */
export function homeSaleTax({ filing, gain, stateRate, priceLevel }) {
  const taxed = Math.max(0, gain - HOME_GAIN_EXCLUSION[filing]) / priceLevel;
  const at15 = Math.min(taxed, CAPITAL_GAINS_20_START[filing]);
  const at20 = taxed - at15;
  const investmentTaxed = Math.max(0, taxed - INVESTMENT_TAX_START[filing] / priceLevel);
  return at15 * 0.15 + at20 * 0.2 + investmentTaxed * 0.038 + (taxed * stateRate) / 100;
}
