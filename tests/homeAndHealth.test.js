import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { premiumComparedWith60, yearlyHealthCost } from '../src/engine/health.js';
import { homeSale, mortgageAfter } from '../src/engine/home.js';
import { assertClose, household } from './support/household.js';

describe('mortgageAfter', () => {
  const thirtyYearLoan = { mbal: 200_000, mpay: 898.09, rate: 3.5 };

  it('follows a standard payment schedule', () => {
    assertClose(mortgageAfter(thirtyYearLoan, 15).balance, 125_627, 5);
    assertClose(mortgageAfter(thirtyYearLoan, 15).paidNextYear, 898.09 * 12);
    assertClose(mortgageAfter(thirtyYearLoan, 30).balance, 0, 5);
  });

  it('charges only what is left in the final year', () => {
    const { paidNextYear } = mortgageAfter({ mbal: 2_500, mpay: 1_000, rate: 0 }, 0);
    assert.equal(paidNextYear, 2_500);
  });

  it('costs nothing without a loan', () => {
    const loan = { mbal: 0, mpay: 0, rate: 5 };
    assert.deepEqual(mortgageAfter(loan, 3), { balance: 0, paidNextYear: 0 });
  });
});

describe('homeSale', () => {
  it('takes costs, the mortgage and tax off the price', () => {
    const owner = household({
      home: 1_000_000,
      basis: 200_000,
      mbal: 100_000,
      scost: 0,
      state: 0,
      status: 's',
    });
    const sale = homeSale(owner, 0);
    assertClose(sale.price, 1_000_000);
    assertClose(sale.tax, 95_800);
    assertClose(sale.net, 1_000_000 - 100_000 - 95_800);
  });

  it('counts growth above inflation only', () => {
    const owner = household({ home: 400_000, hgrow: 2.5, infl: 2.5 });
    assertClose(homeSale(owner, 20).price, 400_000);
  });
});

describe('health costs', () => {
  it('follow the federal age curve before 65', () => {
    assert.equal(premiumComparedWith60(60), 1);
    assertClose(premiumComparedWith60(64), 3 / 2.714);
    assertClose(premiumComparedWith60(21), 1 / 2.714);
  });

  it('switch to the Medicare figure at 65', () => {
    const person = household({ age: 65, h1: 1_500, h2: 600, status: 's' });
    assert.equal(yearlyHealthCost(person, 65), 7_200);
    assert.equal(yearlyHealthCost({ ...person, status: 'm' }, 65), 14_400);
  });

  it('rise faster than other prices', () => {
    const person = household({ age: 65, h2: 600, hx: 2 });
    assertClose(yearlyHealthCost(person, 75), 7_200 * 1.02 ** 10);
  });
});
