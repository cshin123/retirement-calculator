import { RMD_DIVISORS, RMD_FIRST_TABLE_AGE } from './constants.js';

/** Shortfalls below this many dollars are rounding noise. */
const CENT = 0.01;
const SEARCH_STEPS = 30;

/** Penalty rate on early withdrawals. The year of turning 59½ counts as half. */
export function earlyPenaltyRate(age) {
  if (age < 59) return 0.1;
  return age === 59 ? 0.05 : 0;
}

/** Smallest withdrawal the law requires from pre-tax accounts. */
export function requiredWithdrawal(balance, age, startAge) {
  if (age < startAge) return 0;
  const row = Math.min(age - RMD_FIRST_TABLE_AGE, RMD_DIVISORS.length - 1);
  return balance / RMD_DIVISORS[row];
}

/**
 * Smallest amount from `low` to `high` that makes `netOf(amount)` reach
 * `target`, or `high` if nothing does.
 */
function withdrawUntil(netOf, low, high, target) {
  if (high <= low || netOf(high) <= target) return Math.max(low, high);
  let from = low;
  let to = high;
  for (let i = 0; i < SEARCH_STEPS; i++) {
    const middle = (from + to) / 2;
    if (netOf(middle) < target) from = middle;
    else to = middle;
  }
  return to;
}

/**
 * Pays one year's bills from the accounts, in this order: income and required
 * withdrawals, cash, then retirement accounts. Before 59½ money that carries no
 * penalty goes first. Money left over from income is added to cash.
 *
 * @param {object} options
 * @param {number} options.need Spending to cover, before tax.
 * @param {{cash: number, preTax: number, roth: number}} options.balances
 * @param {number} options.required Required pre-tax withdrawal.
 * @param {number} options.penaltyRate
 * @param {number} options.penaltyFree Pre-tax money exempt from the penalty.
 * @param {number} options.rothPaidIn Roth money that comes out free at any age.
 * @param {(preTax: number, rothGrowth: number) => number} options.netIncome
 *   Income left after tax and penalty for given taxed withdrawals.
 */
export function payTheYear({
  need,
  balances,
  required,
  penaltyRate,
  penaltyFree,
  rothPaidIn,
  netIncome,
}) {
  const taken = { cash: 0, preTax: required, rothFree: 0, rothGrowth: 0 };
  let missing = need - netIncome(required, 0);

  if (missing <= 0) {
    taken.cash = missing;
    return { taken, missing: 0 };
  }

  taken.cash = Math.min(missing, balances.cash);
  missing -= taken.cash;
  if (missing <= CENT) return { taken, missing: 0 };

  let target = netIncome(required, 0) + missing;
  const fromPreTax = (limit) => {
    const netOf = (amount) => netIncome(amount, 0);
    taken.preTax = withdrawUntil(netOf, taken.preTax, limit, target);
    missing = target - netOf(taken.preTax);
  };
  const fromRothTaxFree = (limit) => {
    taken.rothFree = Math.min(missing, limit);
    target -= taken.rothFree;
    missing -= taken.rothFree;
  };

  if (penaltyRate === 0) {
    fromPreTax(balances.preTax);
    if (missing > CENT) fromRothTaxFree(balances.roth);
    return { taken, missing: Math.max(0, missing) };
  }

  if (penaltyFree > taken.preTax) fromPreTax(penaltyFree);
  if (missing > CENT) fromRothTaxFree(Math.min(rothPaidIn, balances.roth));
  if (missing > CENT) fromPreTax(balances.preTax);
  if (missing > CENT) {
    const netOf = (growth) => netIncome(taken.preTax, growth);
    const limit = balances.roth - taken.rothFree;
    taken.rothGrowth = withdrawUntil(netOf, 0, limit, target);
    missing = target - netOf(taken.rothGrowth);
  }
  return { taken, missing: Math.max(0, missing) };
}
