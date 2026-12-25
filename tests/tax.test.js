import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FEDERAL_BRACKETS } from '../src/engine/constants.js';
import { bracketTax, homeSaleTax, incomeTax, taxableBenefits } from '../src/engine/tax.js';
import { assertClose } from './support/household.js';

describe('taxableBenefits', () => {
  const taxed = (otherIncome, benefits, more = {}) =>
    taxableBenefits({ filing: 'single', otherIncome, benefits, ...more });

  it('taxes nothing at or below the first threshold', () => {
    assert.equal(taxed(10_000, 30_000), 0);
  });

  it('taxes up to half between the thresholds', () => {
    // Combined income is 15,000 + 15,000 = 30,000, which is 5,000 over.
    assert.equal(taxed(15_000, 30_000), 2_500);
  });

  it('never taxes more than 85%', () => {
    assert.equal(taxed(500_000, 30_000), 25_500);
  });

  it('uses higher thresholds for couples', () => {
    assert.equal(taxed(15_000, 30_000, { filing: 'married' }), 0);
  });

  it('taxes more once prices rise, because the thresholds stay put', () => {
    assert.equal(taxed(15_000, 30_000, { priceLevel: 1 }), 2_500);
    assert.equal(taxed(15_000, 30_000, { priceLevel: 1.25 }) > 2_500, true);
  });
});

describe('bracketTax', () => {
  it('charges each slice its own rate', () => {
    // 12,800 at 10% plus 7,200 at 12%.
    assertClose(bracketTax(20_000, FEDERAL_BRACKETS.single), 1_280 + 864);
  });

  it('is zero with no income', () => {
    assert.equal(bracketTax(0, FEDERAL_BRACKETS.single), 0);
  });
});

describe('incomeTax', () => {
  const single = { filing: 'single', benefits: 0, stateRate: 0 };

  it('works out a retiree with benefits', () => {
    // 50,000 + 25,500 of benefits - 18,700 deduction = 56,800 taxable.
    // 1,280 + 39,225 at 12% + 4,775 at 22% = 7,037.50.
    const tax = incomeTax({ ...single, ordinaryIncome: 50_000, benefits: 30_000, age: 66 });
    assertClose(tax, 7_037.5);
  });

  it('gives a bigger deduction from 65', () => {
    const at64 = incomeTax({ ...single, ordinaryIncome: 25_000, age: 64 });
    const at65 = incomeTax({ ...single, ordinaryIncome: 25_000, age: 65 });
    assertClose(at64 - at65, 210);
  });

  it('adds state tax on income but not on benefits', () => {
    const options = { ...single, ordinaryIncome: 10_000, benefits: 20_000, age: 70 };
    assertClose(incomeTax({ ...options, stateRate: 5 }) - incomeTax(options), 500);
  });
});

describe('homeSaleTax', () => {
  const sale = { filing: 'single', stateRate: 0, priceLevel: 1 };

  it('is zero when the gain is under the exclusion', () => {
    assert.equal(homeSaleTax({ ...sale, gain: 250_000 }), 0);
    assert.equal(homeSaleTax({ ...sale, filing: 'married', gain: 500_000 }), 0);
  });

  it('is zero on a loss', () => {
    assert.equal(homeSaleTax({ ...sale, gain: -40_000 }), 0);
  });

  it('adds the investment tax to a large gain', () => {
    // 550,000 taxed: 15% is 82,500, plus 3.8% of the 350,000 over 200,000.
    assertClose(homeSaleTax({ ...sale, gain: 800_000 }), 95_800);
  });

  it('charges 20% on the largest gains', () => {
    // 600,000 taxed: 563,200 at 15%, 36,800 at 20%, 3.8% of 400,000.
    assertClose(homeSaleTax({ ...sale, gain: 850_000 }), 84_480 + 7_360 + 15_200);
  });
});
