import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  benefitFromEarnings,
  earningsFromBenefit,
  shareKeptAfterStopping,
  yearlyBenefit,
} from '../src/engine/socialSecurity.js';
import { assertClose, household } from './support/household.js';

describe('benefit formula', () => {
  it('replaces 90%, then 32%, then 15% of earnings', () => {
    assertClose(benefitFromEarnings(1_000), 900);
    assertClose(benefitFromEarnings(2_340), 1_206 + 320);
    assertClose(benefitFromEarnings(9_077), 1_206 + 2_155.84 + 150);
  });

  it('can be run in reverse', () => {
    for (const earnings of [500, 1_340, 5_000, 8_077, 12_000]) {
      assertClose(earningsFromBenefit(benefitFromEarnings(earnings)), earnings);
    }
  });
});

describe('shareKeptAfterStopping', () => {
  const worker = household({ age: 45, yrs: 23, ss: 2_600, claim: '67' });

  it('keeps everything when work continues to 67', () => {
    assertClose(shareKeptAfterStopping(worker, 67), 1);
  });

  it('keeps everything with 35 years of work already', () => {
    assertClose(shareKeptAfterStopping({ ...worker, age: 60, yrs: 38 }, 60), 1);
  });

  it('cuts the benefit by less than the cut in years', () => {
    // Stopping now leaves 23 of 35 years, about 66%.
    const kept = shareKeptAfterStopping(worker, 45);
    assert.ok(kept > 23 / 35 && kept < 1);
  });

  it('pays nothing with under 10 years of work', () => {
    assert.equal(shareKeptAfterStopping({ ...worker, yrs: 4 }, 50), 0);
  });

  it('leaves a check that has already started alone', () => {
    assert.equal(shareKeptAfterStopping({ ...worker, claim: 'now', yrs: 0 }, 45), 1);
  });
});

describe('yearlyBenefit', () => {
  const worker = household({ age: 60, yrs: 35, ss: 2_000 });

  it('is smaller when claimed early and bigger when claimed late', () => {
    assertClose(yearlyBenefit({ ...worker, claim: '62' }, 62), 24_000 * 0.7);
    assertClose(yearlyBenefit({ ...worker, claim: '67' }, 62), 24_000);
    assertClose(yearlyBenefit({ ...worker, claim: '70' }, 62), 24_000 * 1.24);
  });
});
