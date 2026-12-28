import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ASSUMPTIONS,
  EXAMPLE_VALUES,
  FIELDS,
  isValid,
  parseNumber,
  showValue,
  spendSliderMax,
  stepValue,
} from '../src/fields.js';
import { Store } from '../src/store.js';
import { memoryStorage } from './support/household.js';

describe('fields', () => {
  it('start from valid examples', () => {
    for (const field of Object.values(FIELDS)) {
      assert.ok(isValid(field, field.example), field.id);
    }
  });

  it('read typed amounts', () => {
    assert.equal(parseNumber('$1,200'), 1_200);
    assert.equal(parseNumber(' 4.5% '), 4.5);
    assert.equal(parseNumber('−2'), -2);
    assert.ok(Number.isNaN(parseNumber('')));
    assert.ok(Number.isNaN(parseNumber('abc')));
  });

  it('refuse values outside their limits', () => {
    assert.equal(isValid(FIELDS.age, 17), false);
    assert.equal(isValid(FIELDS.age, 45.5), false);
    assert.equal(isValid(FIELDS.spend, -1), false);
    assert.equal(isValid(FIELDS.spend, NaN), false);
    assert.equal(isValid(FIELDS.status, 'x'), false);
    assert.equal(isValid(FIELDS.status, 'm'), true);
  });

  it('keep the end of the spending slider in place, however often it is reached', () => {
    const end = spendSliderMax(3_500);
    assert.equal(end, 15_000);
    assert.equal(spendSliderMax(end), end);
    const typed = spendSliderMax(17_320);
    assert.equal(typed, 17_350);
    assert.equal(spendSliderMax(typed), typed);
  });

  it('step up and down, stopping at the limits', () => {
    assert.equal(stepValue(FIELDS.pre, 6, 1), 6.5);
    assert.equal(stepValue(FIELDS.infl, 2.3, -1), 1.8);
    assert.equal(stepValue(FIELDS.pre, 11.8, 1), 12);
    assert.equal(stepValue(FIELDS.end, 70, -1), 70);
  });

  it('let every assumption be stepped', () => {
    for (const field of ASSUMPTIONS) assert.ok(field.step > 0, field.id);
  });

  it('show money with commas', () => {
    assert.equal(showValue(FIELDS.k401, 300_000), '300,000');
    assert.equal(showValue(FIELDS.age, 45), '45');
  });
});

describe('Store', () => {
  it('starts with examples that are not marked as filled in', () => {
    const store = new Store();
    assert.deepEqual(store.values, EXAMPLE_VALUES);
    assert.equal(store.isFilledIn('age'), false);
    assert.equal(store.canUndo, false);
  });

  it('undoes a run of typing in one step', () => {
    const store = new Store();
    store.edit('spend', 4);
    store.edit('spend', 40);
    store.edit('spend', 4_000);
    store.undo();
    assert.equal(store.values.spend, EXAMPLE_VALUES.spend);
    assert.equal(store.isFilledIn('spend'), false);
  });

  it('undoes separate edits one at a time', () => {
    const store = new Store();
    store.edit('spend', 4_000);
    store.endEdit();
    store.edit('spend', 5_000);
    store.undo();
    assert.equal(store.values.spend, 4_000);
  });

  it('puts the original value back when a box is cleared', () => {
    const store = new Store();
    store.fill('pre', 9);
    store.clear('pre');
    assert.equal(store.values.pre, EXAMPLE_VALUES.pre);
    assert.equal(store.isFilledIn('pre'), false);
  });

  it('can undo starting over', () => {
    const store = new Store();
    store.edit('age', 30);
    store.reset();
    assert.equal(store.values.age, EXAMPLE_VALUES.age);
    store.undo();
    assert.equal(store.values.age, 30);
  });

  it('works out guesses, but never over something filled in', () => {
    const store = new Store();
    store.fill('home', 900_000);
    store.fill('rent', 2_222);
    store.refreshGuesses();
    assert.equal(store.values.nprice, 600_000);
    assert.equal(store.values.rent, 2_222);
  });

  it('remembers what was filled in between visits', () => {
    const storage = memoryStorage();
    const first = new Store(storage);
    first.edit('age', 52);
    first.choosePlan('rent');
    first.save();

    const second = new Store(storage);
    second.load();
    assert.equal(second.values.age, 52);
    assert.equal(second.housePlan, 'rent');
    assert.equal(second.isFilledIn('spend'), false);
  });

  it('skips saved data that is broken or out of range', () => {
    const load = (text) => {
      const store = new Store(memoryStorage({ retnum1: text }));
      store.load();
      return store;
    };
    assert.deepEqual(load('not json').values, EXAMPLE_VALUES);
    const saved = { v: { age: 900, spend: 2_000 }, t: { age: 1, spend: 1 }, plan: 'sell it' };
    const store = load(JSON.stringify(saved));
    assert.equal(store.values.age, EXAMPLE_VALUES.age);
    assert.equal(store.values.spend, 2_000);
    assert.equal(store.housePlan, 'keep');
  });

  it('keeps working when the browser refuses to save', () => {
    const blocked = {
      getItem: () => null,
      setItem: () => {
        throw new Error('blocked');
      },
    };
    assert.doesNotThrow(() => new Store(blocked).save());
  });
});
