/**
 * Writes made-up households and this model's results for them, so that
 * reference_model.py can check them.
 *
 *   node make-reference-cases.js cases.json [households]
 */
import { writeFile } from 'node:fs/promises';
import { runPlan } from '../../src/engine/plan.js';
import { FIELDS, GUESSES } from '../../src/fields.js';
import { HOUSE_PLANS } from '../../src/store.js';

const [path = 'cases.json', count = '60'] = process.argv.slice(2);

/** Repeatable random numbers (mulberry32), so a failure can be run again. */
function randomNumbers(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

const random = randomNumbers(2027);
const between = (low, high, step = 1) =>
  low + step * Math.floor(random() * (Math.floor((high - low) / step) + 1));
const pick = (options) => options[between(0, options.length - 1)];

function randomHousehold() {
  const age = between(22, 72);
  const k401 = between(0, 1_500_000, 10_000);
  const roth = between(0, 400_000, 10_000);
  const values = {
    ...Object.fromEntries(Object.values(FIELDS).map((field) => [field.id, field.example])),
    age,
    k401,
    roth,
    status: pick(['s', 'm']),
    retire: between(age, Math.max(age, 72)),
    end: between(85, 100),
    other: between(0, 500_000, 10_000),
    k401c: between(0, 2_500, 100),
    rothc: between(0, 700, 50),
    otherc: between(0, 1_000, 100),
    spend: between(1_500, 9_000, 100),
    ss: between(0, 4_000, 100),
    home: between(0, 1_500_000, 50_000),
    mbal: between(0, 400_000, 10_000),
    rate: between(0, 8),
    pre: between(3, 8),
    post: between(2, 6),
    infl: between(1, 4),
    state: between(0, 9),
    pension: pick([0, 0, 1_500]),
    part: pick([0, 0, 1_500]),
    ira: between(0, k401, 10_000),
    sellAuto: true,
  };
  for (const [id, guess] of Object.entries(GUESSES)) values[id] = guess(values);
  if (age < 67) values.claim = pick(['62', '65', '67', '70']);
  return values;
}

const year = new Date().getFullYear();
const cases = [];
for (let i = 0; i < Number(count); i++) {
  const v = randomHousehold();
  for (const p of HOUSE_PLANS) {
    const { need, have, shortAge } = runPlan(v, p);
    cases.push({ v, p, year, need, have, short: shortAge });
  }
}
await writeFile(path, JSON.stringify(cases));
console.log(`Wrote ${cases.length} cases to ${path}`);
