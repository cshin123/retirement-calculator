import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyze, comparePlans, measureRisks, saleSteps } from '../src/analysis.js';
import { moneyLasts } from '../src/engine/plan.js';
import { dollars, escapeHtml, shortDollars, shortfall } from '../src/format.js';
import { findNotices } from '../src/notices.js';
import { Store } from '../src/store.js';
import { waysToAdjust, waysToRetireSooner } from '../src/suggestions.js';
import { assumptionsInWords, compareInWords, headline, resultsAsText } from '../src/wording.js';

function analyzeWith(changes = {}, plan = 'keep') {
  const store = new Store();
  for (const [id, value] of Object.entries(changes)) store.fill(id, value);
  store.choosePlan(plan);
  return analyze(store);
}

describe('format', () => {
  it('writes dollars in full and in short', () => {
    assert.equal(dollars(1_234.4), '$1,234');
    assert.equal(dollars(-50), '−$50');
    assert.equal(shortDollars(1_230_000), '$1.23M');
    assert.equal(shortDollars(1_200_000), '$1.2M');
    assert.equal(shortDollars(999_600), '$1.0M');
    assert.equal(shortDollars(45_400), '$45K');
  });

  it('makes a shortfall match the rounded figures on screen', () => {
    assert.equal(shortfall({ need: 100_499, have: 50_501 }), 100_000 - 51_000);
  });

  it('escapes text for HTML', () => {
    assert.equal(escapeHtml('<b>"&'), '&#60;b&#62;&#34;&#38;');
  });
});

describe('analyze', () => {
  it('uses the earliest age until one is chosen', () => {
    const analysis = analyzeWith();
    assert.equal(analysis.picksEarliest, true);
    assert.equal(analysis.result.retireAge, analysis.earliest);
    assert.ok(analysis.saferAge === null || analysis.saferAge >= analysis.earliest);
  });

  it('treats someone without a home as a renter', () => {
    const analysis = analyzeWith({ home: 0 }, 'rent');
    assert.equal(analysis.ownsHome, false);
    assert.equal(analysis.household.hcost, analysis.household.rent);
    assert.equal(comparePlans(analysis).length, 1);
  });
});

describe('measureRisks', () => {
  it('lists the biggest delays first and never brings retirement forward', () => {
    const delays = measureRisks(analyzeWith()).map((risk) => risk.delay);
    assert.ok(delays.length >= 5);
    assert.ok(delays.every((delay) => delay >= 0));
    assert.deepEqual(
      delays,
      delays.toSorted((a, b) => b - a),
    );
  });
});

describe('saleSteps', () => {
  it('adds up to the dollar', () => {
    const steps = saleSteps(comparePlans(analyzeWith()));
    let running = 0;
    for (const { amount, isTotal } of steps) {
      if (isTotal && running) assert.equal(amount, running);
      running = isTotal ? amount : running + amount;
    }
  });
});

describe('suggestions', () => {
  it('to retire sooner really do, by the years they claim', () => {
    const analysis = analyzeWith();
    const steps = waysToRetireSooner(analysis);
    assert.ok(steps.length > 0);
    for (const step of steps) {
      const [, age] = step.detail.match(/^Retire at (\d+)/);
      const plan = step.housePlan ?? 'keep';
      const tried = { ...analysis.household, ...step.change, retire: Number(age) };
      assert.ok(Number(age) < analysis.earliest);
      assert.equal(moneyLasts(tried, plan), true, step.title);
    }
  });

  it('that say they close the whole gap do close it', () => {
    const analysis = analyzeWith({ retire: 56 });
    assert.ok(analysis.result.gap < 0);
    const closing = waysToAdjust(analysis, comparePlans(analysis)).filter(
      (step) => step.detail.includes('Closes the whole gap') && step.change,
    );
    assert.ok(closing.length >= 2);
    for (const { title, change } of closing) {
      assert.equal(moneyLasts({ ...analysis.household, ...change }, 'keep'), true, title);
    }
  });

  it('to spend more still leave money that lasts', () => {
    const analysis = analyzeWith({ retire: 66 });
    const step = waysToAdjust(analysis, comparePlans(analysis)).find((s) => s.change?.spend);
    assert.ok(step.change.spend > analysis.household.spend);
    assert.equal(moneyLasts({ ...analysis.household, ...step.change }, 'keep'), true);
  });
});

describe('findNotices', () => {
  const noticesFor = (changes) => findNotices(analyzeWith(changes)).join('\n');

  it('points out inputs that look wrong', () => {
    assert.match(noticesFor({ mbal: 300_000, mpay: 100 }), /doesn’t cover the interest/);
    assert.match(noticesFor({ rothc: 2_000 }), /Roth IRA limit of \$7,500/);
    assert.match(noticesFor({ rothc: 2_000, age: 50, status: 'm' }), /limit of \$17,200/);
    assert.match(noticesFor({ age: 60, retire: 50 }), /before your current age/);
    assert.match(noticesFor({ age: 64, claim: '62' }), /You’re past 62/);
    assert.match(noticesFor({ age: 50, claim: 'now' }), /can’t start before 62/);
    assert.match(noticesFor({ retire: 80, end: 75 }), /needs to be later/);
  });

  it('explains the cost of stopping early', () => {
    const text = noticesFor({ retire: 48 });
    assert.match(text, /early withdrawal penalties/);
    assert.match(text, /lowers your Social Security estimate/);
  });
});

describe('wording', () => {
  it('leads with the earliest age', () => {
    const analysis = analyzeWith();
    assert.equal(headline(analysis).answer, `At ${analysis.earliest}`);
  });

  it('is plain about every kind of answer', () => {
    const answer = (changes) => headline(analyzeWith(changes)).answer;
    assert.equal(answer({ other: 20_000_000 }), 'You can retire now');
    assert.equal(answer({ retire: 46 }), 'Not yet');
    assert.equal(answer({ retire: 75 }), 'Yes, it lasts');
    const nothing = { k401: 0, roth: 0, other: 0, k401c: 0, rothc: 0, ss: 0 };
    assert.equal(answer(nothing), 'Not by 80 yet');
  });

  it('spells out the assumptions in use', () => {
    const text = assumptionsInWords(analyzeWith({ pre: 7, infl: 3, end: 100 }));
    assert.match(text, /7% a year until you retire and 4% after/);
    assert.match(text, /prices rise 3% a year, and you live to 100/);
    assert.doesNotMatch(assumptionsInWords(analyzeWith({ other: 20_000_000 })), /until you retire/);
  });

  it('names the plan that gets there soonest', () => {
    const plan = (name, earliest, gap = 0) => ({ plan: name, earliest, result: { gap } });
    const text = compareInWords([plan('keep', 60), plan('down', 57), plan('rent', null)], 45);
    assert.match(text, /^Selling and buying smaller gets you there soonest, at 57\./);
    assert.match(text, /Selling and renting doesn’t get there by 80\./);

    const none = compareInWords([plan('keep', null, -9), plan('rent', null, -5)], 45);
    assert.match(none, /selling and renting gets closest/);
  });

  it('says the copied results are not advice, and flags example numbers', () => {
    const analysis = analyzeWith();
    const text = resultsAsText(analysis, comparePlans(analysis), true);
    assert.match(text, /some figures are still examples/);
    assert.match(text, /Assumes savings grow/);
    assert.match(text, /not financial advice/);
  });
});
