import { analyze } from '../../src/analysis.js';
import { EXAMPLE_VALUES } from '../../src/fields.js';
import { Store } from '../../src/store.js';

/** A household for tests: the page's made-up example with some values changed. */
export const household = (changes = {}) => ({ ...EXAMPLE_VALUES, sellAuto: true, ...changes });

/**
 * No growth, inflation, tax or income, so results can be worked out by hand:
 * $1,000 a month of spending from cash.
 */
export const plainHousehold = (changes = {}) =>
  household({
    age: 70,
    retire: 70,
    end: 79,
    k401: 0,
    roth: 0,
    other: 120_000,
    k401c: 0,
    rothc: 0,
    spend: 1_000,
    ss: 0,
    claim: 'now',
    home: 0,
    mbal: 0,
    mpay: 0,
    hcost: 0,
    h1: 0,
    h2: 0,
    pre: 0,
    post: 0.4, // Offsets the tax drag on savings held outside retirement accounts.
    infl: 0,
    hx: 0,
    hgrow: 0,
    state: 0,
    ...changes,
  });

export function assertClose(actual, expected, tolerance = 0.01) {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`Expected ${expected} (within ${tolerance}), got ${actual}`);
  }
}

/** Stands in for the browser's localStorage. */
export function memoryStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
  };
}

/** Analyzes the page's example with some boxes filled in. */
export function analyzeWith(changes = {}, housePlan = 'keep') {
  const store = new Store();
  for (const [id, value] of Object.entries(changes)) store.fill(id, value);
  store.choosePlan(housePlan);
  return analyze(store);
}
