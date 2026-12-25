import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { earliestAge, moneyLasts, runPlan } from '../src/engine/plan.js';
import { assertClose, household, plainHousehold } from './support/household.js';

describe('runPlan', () => {
  it('needs exactly what will be spent when nothing grows', () => {
    // Ten years, ages 70 to 79, at 12,000 a year.
    const result = runPlan(plainHousehold(), 'keep');
    assertClose(result.need, 120_000, 5);
    assert.equal(result.have, 120_000);
    assert.equal(result.years.length, 10);
  });

  it('says when the money runs out', () => {
    const result = runPlan(plainHousehold({ other: 60_000 }), 'keep');
    assert.equal(result.shortAge, 75);
    assertClose(result.gap, -60_000, 5);
  });

  it('counts monthly saving until retirement', () => {
    const saver = plainHousehold({ age: 60, other: 0, k401: 10_000, k401c: 100, yrs: 0 });
    assertClose(runPlan(saver, 'keep').have, 10_000 + 12_000);
  });

  it('needs less with a pension', () => {
    const result = runPlan(plainHousehold({ pension: 1_000, penage: 70 }), 'keep');
    assertClose(result.need, 0, 5);
  });

  it('charges the early withdrawal penalty', () => {
    const early = household({ age: 45, retire: 45, k401: 3_000_000, other: 0, roth: 0 });
    assert.ok(runPlan(early, 'keep').penalties > 0);
    assert.equal(runPlan({ ...early, age: 60, retire: 60 }, 'keep').penalties, 0);
  });

  it('exempts a 401(k) from the penalty when leaving work at 55, but not an IRA', () => {
    const leaver = household({ age: 55, retire: 55, k401: 3_000_000, other: 0, roth: 0 });
    assert.equal(runPlan({ ...leaver, ira: 0 }, 'keep').penalties, 0);
    assert.ok(runPlan({ ...leaver, ira: 3_000_000 }, 'keep').penalties > 0);
  });

  it('brings in cash only when the home is sold', () => {
    assert.equal(runPlan(household(), 'keep').cashFromHome, 0);
    const smaller = runPlan(household(), 'down').cashFromHome;
    const renting = runPlan(household(), 'rent').cashFromHome;
    assert.ok(renting > smaller);
  });
});

describe('what should make a plan harder or easier', () => {
  const base = household({ retire: 62 });
  const gapWith = (changes) => runPlan({ ...base, ...changes }, 'keep').gap;
  const gap = gapWith({});

  const worse = {
    'spending more': { spend: base.spend + 500 },
    'higher inflation': { infl: base.infl + 1 },
    'lower returns': { pre: base.pre - 1, post: base.post - 1 },
    'living longer': { end: base.end + 5 },
    'higher state tax': { state: base.state + 3 },
    'a cut to benefits': { stress: { benefitCut: true } },
    'assisted living': { stress: { assistedLiving: true } },
    'dearer insurance': { stress: { earlyHealthFactor: 1.5 } },
  };
  for (const [name, changes] of Object.entries(worse)) {
    it(`is harder with ${name}`, () => assert.ok(gapWith(changes) < gap));
  }

  const better = {
    'more savings': { k401: base.k401 + 100_000 },
    'more saved each month': { k401c: base.k401c + 300 },
    'part-time work': { part: 1_000 },
    'a pension': { pension: 500 },
  };
  for (const [name, changes] of Object.entries(better)) {
    it(`is easier with ${name}`, () => assert.ok(gapWith(changes) > gap));
  }
});

describe('earliestAge', () => {
  it('finds the first age that works, and no earlier one does', () => {
    const person = household();
    const age = earliestAge(person, 'keep');
    assert.equal(moneyLasts({ ...person, retire: age }, 'keep'), true);
    assert.equal(moneyLasts({ ...person, retire: age - 1 }, 'keep'), false);
  });

  it('is today for someone with plenty', () => {
    assert.equal(earliestAge(household({ other: 20_000_000 }), 'keep'), 45);
  });

  it('is null when nothing up to 80 works', () => {
    const broke = household({ k401: 0, roth: 0, other: 0, k401c: 0, rothc: 0, ss: 0 });
    assert.equal(earliestAge(broke, 'keep'), null);
  });
});
