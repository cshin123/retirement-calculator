import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { earlyPenaltyRate, payTheYear, requiredWithdrawal } from '../src/engine/withdrawals.js';
import { assertClose } from './support/household.js';

/** A flat 20% tax and a 10% penalty keep the arithmetic easy to check. */
const pay = (options) =>
  payTheYear({
    need: 0,
    balances: { cash: 0, preTax: 0, roth: 0 },
    required: 0,
    penaltyRate: 0,
    penaltyFree: 0,
    rothPaidIn: 0,
    netIncome: (preTax) => preTax * 0.8,
    ...options,
  });

describe('earlyPenaltyRate', () => {
  it('ends at 59½, so the year of turning 59 counts as half', () => {
    assert.deepEqual([58, 59, 60].map(earlyPenaltyRate), [0.1, 0.05, 0]);
  });
});

describe('requiredWithdrawal', () => {
  it('starts at the required age', () => {
    assert.equal(requiredWithdrawal(265_000, 72, 73), 0);
    assert.equal(requiredWithdrawal(265_000, 73, 73), 10_000);
    assert.equal(requiredWithdrawal(265_000, 74, 75), 0);
  });

  it('has a figure for very old ages', () => {
    assert.ok(requiredWithdrawal(100_000, 130, 75) > 0);
  });
});

describe('payTheYear', () => {
  it('uses cash first', () => {
    const { taken, missing } = pay({
      need: 5_000,
      balances: { cash: 8_000, preTax: 50_000, roth: 50_000 },
    });
    assert.deepEqual(taken, { cash: 5_000, preTax: 0, rothFree: 0, rothGrowth: 0 });
    assert.equal(missing, 0);
  });

  it('takes enough from the 401(k) to cover the tax too', () => {
    const { taken } = pay({ need: 8_000, balances: { cash: 0, preTax: 50_000, roth: 50_000 } });
    assertClose(taken.preTax, 10_000, 0.05);
    assert.equal(taken.rothFree, 0);
  });

  it('turns to the Roth last', () => {
    const { taken, missing } = pay({
      need: 12_000,
      balances: { cash: 0, preTax: 10_000, roth: 50_000 },
    });
    assert.equal(taken.preTax, 10_000);
    assertClose(taken.rothFree, 4_000);
    assertClose(missing, 0);
  });

  it('puts spare income into cash', () => {
    const { taken } = pay({
      need: 1_000,
      required: 5_000,
      balances: { cash: 0, preTax: 50_000, roth: 0 },
    });
    assert.equal(taken.cash, -3_000);
  });

  it('reports what it cannot pay', () => {
    const { missing } = pay({
      need: 10_000,
      balances: { cash: 1_000, preTax: 5_000, roth: 2_000 },
    });
    assertClose(missing, 3_000);
  });

  it('uses penalty-free money first before 59½', () => {
    const early = {
      need: 10_000,
      penaltyRate: 0.1,
      penaltyFree: 5_000,
      rothPaidIn: 3_000,
      balances: { cash: 0, preTax: 50_000, roth: 20_000 },
      netIncome: (preTax) => preTax * 0.8 - Math.max(0, preTax - 5_000) * 0.1,
    };
    const { taken, missing } = pay(early);
    // 4,000 after tax from the exempt 5,000, then 3,000 paid into the Roth,
    // then 3,000 more at 70 cents on the dollar.
    assert.equal(taken.rothFree, 3_000);
    assertClose(taken.preTax, 5_000 + 3_000 / 0.7, 0.05);
    assert.equal(taken.rothGrowth, 0);
    assertClose(missing, 0, 0.05);
  });
});
