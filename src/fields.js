/**
 * The boxes on the page: labels, limits, starting examples, and the guesses
 * used for boxes nobody has filled in.
 *
 * @typedef {object} Field
 * @property {string} id Also the name of the value in `Household`.
 * @property {string} label
 * @property {'money'|'age'|'percent'|'choice'} kind
 * @property {number|string} example
 * @property {number} [min]
 * @property {number} [max]
 * @property {[string, string][]} [options] For `choice`: value and label.
 * @property {string} [hint]
 * @property {number} [step] How far the − and + buttons move it.
 */

const MOST_MONEY = 50_000_000;

const money = (id, label, example, max, hint) => ({
  id,
  label,
  kind: 'money',
  example,
  min: 0,
  max,
  hint,
});
const whole = (id, label, example, min, max, hint) => ({
  id,
  label,
  kind: 'age',
  example,
  min,
  max,
  hint,
});
const percent = (id, label, example, min, max, hint) => ({
  id,
  label,
  kind: 'percent',
  example,
  min,
  max,
  hint,
});
const choice = (id, label, example, options, hint) => ({
  id,
  label,
  kind: 'choice',
  example,
  options,
  hint,
});

const claimingAges = ['62', '63', '64', '65', '66', '67', '68', '69', '70'];

/** Boxes shown first. */
export const MAIN_GROUPS = [
  {
    title: 'You',
    fields: [
      choice('status', 'Single or married', 's', [
        ['s', 'Single'],
        ['m', 'Married'],
      ]),
      whole('age', 'Your age', 45, 18, 95),
      whole('retire', 'Age to retire', 65, 18, 95, 'Leave this alone to see your earliest age.'),
    ],
  },
  {
    title: 'Your savings',
    fields: [
      money('k401', 'In your 401(k)', 300_000, MOST_MONEY, 'Add any 403(b) or traditional IRA.'),
      money('roth', 'In your Roth IRA', 60_000, MOST_MONEY),
      money('other', 'Other savings', 50_000, MOST_MONEY),
      money(
        'k401c',
        'Going into the 401(k) each month',
        1_500,
        20_000,
        'Include your employer’s match.',
      ),
      money('rothc', 'Going into the Roth each month', 400, 10_000),
    ],
  },
  {
    title: 'Living in retirement',
    fields: [
      money(
        'spend',
        'Monthly spending',
        3_500,
        200_000,
        'Food, car, travel, fun. Leave out housing, health and taxes.',
      ),
      money(
        'ss',
        'Monthly Social Security at 67',
        2_600,
        20_000,
        'Or your current check. Look it up at ssa.gov/myaccount. The average is about $2,170.',
      ),
    ],
  },
  {
    title: 'Your house',
    fields: [
      money('home', 'What it’s worth', 420_000, MOST_MONEY, 'Enter 0 if you don’t own one.'),
      money('mbal', 'Left on the mortgage', 210_000, MOST_MONEY),
    ],
  },
];

/** What the answer rests on. Shown near it, each marked as an assumption. */
export const ASSUMPTIONS = [
  {
    ...percent(
      'pre',
      'Savings grow before retiring',
      6,
      0,
      12,
      'Each year, with inflation included.',
    ),
    step: 0.5,
  },
  {
    ...percent(
      'post',
      'Savings grow in retirement',
      4,
      0,
      12,
      'Each year. Set lower to be cautious.',
    ),
    step: 0.5,
  },
  { ...percent('infl', 'Prices rise', 2.5, 0, 10, 'Inflation each year.'), step: 0.5 },
  { ...whole('end', 'Plan to age', 95, 70, 105, 'Longer is safer.'), step: 1 },
];

/** Boxes tucked away under "Make it more exact". */
export const EXTRA_GROUPS = [
  {
    title: 'Costs of the house now',
    fields: [
      money('mpay', 'Monthly mortgage payment', 1_600, 100_000, 'Principal and interest only.'),
      percent('rate', 'Mortgage rate', 5, 0, 20),
      money('hcost', 'Monthly tax, insurance, upkeep', 750, 50_000, 'Include HOA fees.'),
      money(
        'basis',
        'What you paid, plus improvements',
        195_000,
        MOST_MONEY,
        'Used for tax on a sale.',
      ),
    ],
  },
  {
    title: 'If you sell, or rent',
    fields: [
      whole('sell', 'Age when you sell', 65, 18, 105, 'We assume the day you retire.'),
      percent('scost', 'Selling and moving costs', 8, 0, 30, 'Share of the sale price.'),
      money('nprice', 'Price of a smaller home', 280_000, MOST_MONEY),
      money('ncost', 'Its monthly tax, insurance, upkeep', 500, 50_000),
      money('rent', 'Monthly rent', 1_750, 50_000, 'Include renter’s insurance.'),
    ],
  },
  {
    title: 'Social Security, work, pension, health',
    fields: [
      choice(
        'claim',
        'Start Social Security at',
        '67',
        [['now', 'Already on it'], ...claimingAges.map((age) => [age, age])],
        'If already on it, enter your current check above.',
      ),
      whole('yrs', 'Years you’ve worked so far', 23, 0, 60, 'Social Security counts your best 35.'),
      money('part', 'Part-time pay after you retire, monthly', 0, 100_000, 'Before taxes.'),
      whole('partend', 'Part-time work ends at age', 65, 18, 95),
      money('pension', 'Monthly pension', 0, 100_000, 'Treated as rising with inflation.'),
      whole('penage', 'Pension starts at age', 65, 18, 95),
      money(
        'h1',
        'Monthly health costs before 65',
        1_500,
        20_000,
        'Per person, priced for age 60. We adjust it for other ages.',
      ),
      money('h2', 'Monthly health costs from 65', 600, 20_000, 'Per person.'),
    ],
  },
  {
    title: 'Reaching savings before 59½',
    fields: [
      money(
        'ira',
        'Part of the 401(k) box that’s in an IRA',
        0,
        MOST_MONEY,
        'IRAs don’t get the age 55 exception.',
      ),
      money(
        'rbasis',
        'Part of the Roth that you put in',
        35_000,
        MOST_MONEY,
        'This part can come out any time, free of tax and penalty.',
      ),
    ],
  },
  {
    title: 'State tax, home value, other saving',
    fields: [
      money('otherc', 'Going into other savings each month', 0, 100_000),
      percent('hx', 'Health costs rise faster by', 1.5, 0, 8),
      percent('hgrow', 'Home value growth', 3, -5, 10),
      percent('state', 'State income tax', 4, 0, 14, 'Zero in states like Florida and Texas.'),
    ],
  },
];

/** @type {Record<string, Field>} */
export const FIELDS = Object.fromEntries(
  [...MAIN_GROUPS, { fields: ASSUMPTIONS }, ...EXTRA_GROUPS]
    .flatMap((group) => group.fields)
    .map((f) => [f.id, f]),
);

export const EXAMPLE_VALUES = Object.fromEntries(
  Object.values(FIELDS).map((field) => [field.id, field.example]),
);

/** Boxes that hold a made-up example until someone fills them in. */
export const EXAMPLE_IDS = MAIN_GROUPS.flatMap((group) => group.fields.map((f) => f.id)).filter(
  (id) => id !== 'retire',
);

const roundTo = (step, value) => Math.round(value / step) * step;

/**
 * Guesses for boxes nobody has filled in, worked out from the ones they have.
 * Order matters: `ncost` uses the guess for `nprice`.
 *
 * @type {Record<string, (values: Record<string, any>) => number|string>}
 */
export const GUESSES = {
  yrs: (v) => Math.max(0, Math.min(45, v.age - 22)),
  rbasis: (v) => roundTo(5_000, v.roth * 0.6),
  claim: (v) => (v.age > 67 ? 'now' : '67'),
  mpay: (v) => roundTo(50, v.mbal * 0.0075),
  hcost: (v) => roundTo(50, (v.home * 0.0213) / 12),
  basis: (v) => roundTo(5_000, v.home * 0.467),
  nprice: (v) => roundTo(5_000, v.home * 0.667),
  ncost: (v) => roundTo(50, (v.nprice * 0.022) / 12),
  rent: (v) => (v.home ? Math.max(1_200, roundTo(50, v.home * 0.0042)) : 1_900),
};

/** The most the spending slider offers. Far beyond it, the need dwarfs the island and flattens it. */
const MOST_ON_SPEND_SLIDER = 15_000;

/**
 * Where the spending slider ends. It's the same place for nearly everyone, so dragging to the end
 * never makes room for more. Someone who typed a bigger amount gets a slider that ends there.
 *
 * @param {number} spend
 */
export const spendSliderMax = (spend) => Math.max(MOST_ON_SPEND_SLIDER, Math.ceil(spend / 50) * 50);

/** Whether a value could have been typed into a box. */
export function isValid(field, value) {
  if (field.kind === 'choice') return field.options.some(([option]) => option === value);
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (field.kind === 'age' && !Number.isInteger(value)) return false;
  return value >= field.min && value <= field.max;
}

/** The value one press of − or + away, kept within the limits. */
export function stepValue(field, value, direction) {
  const next = Math.round((value + direction * field.step) * 100) / 100;
  return Math.max(field.min, Math.min(field.max, next));
}

/** Reads typed text such as "$1,200" as a number, or NaN. */
export function parseNumber(text) {
  const cleaned = text.replace(/[$,%\s]/g, '').replace('−', '-');
  return cleaned === '' ? NaN : Number(cleaned);
}

/** A value as it appears in its box. */
export const showValue = (field, value) =>
  field.kind === 'money' ? value.toLocaleString('en-US') : String(value);
