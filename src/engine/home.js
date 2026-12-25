import { filingStatus, homeSaleTax } from './tax.js';

/**
 * Mortgage balance after some years, and what is paid in the year after that.
 * Both are in the dollars of that year, because a mortgage payment is fixed.
 *
 * @param {{mbal: number, mpay: number, rate: number}} loan
 * @param {number} years
 */
export function mortgageAfter({ mbal, mpay, rate }, years) {
  const monthlyRate = rate / 1200;
  let balance = mbal;
  for (let month = 0; month < 12 * years && balance > 0; month++) {
    balance = Math.max(0, balance * (1 + monthlyRate) - mpay);
  }

  let owed = balance;
  let paidNextYear = 0;
  for (let month = 0; month < 12 && owed > 0; month++) {
    const due = owed * (1 + monthlyRate);
    const payment = Math.min(due, mpay);
    paidNextYear += payment;
    owed = due - payment;
  }
  return { balance, paidNextYear };
}

/**
 * What a home sale brings in, in today's dollars.
 *
 * @param {import('./types.js').Household} household
 * @param {number} years Years from now.
 */
export function homeSale(household, years) {
  const { home, hgrow, infl, scost, basis, state, status } = household;
  const priceLevel = (1 + infl / 100) ** years;
  const price = (home * (1 + hgrow / 100) ** years) / priceLevel;
  const costs = (price * scost) / 100;
  const payoff = mortgageAfter(household, years).balance / priceLevel;
  const tax = homeSaleTax({
    filing: filingStatus(status),
    gain: (price - costs) * priceLevel - basis,
    stateRate: state,
    priceLevel,
  });
  return { price, costs, payoff, tax, net: price - costs - payoff - tax };
}
