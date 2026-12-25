/**
 * Tax, benefit and insurance figures used by the model.
 *
 * These change every year. Update this file, then the "Sources" list in
 * index.html, and run `npm test`.
 */

/** Tax year the figures below belong to. */
export const TAX_YEAR = 2027;

/**
 * Federal brackets as [top of bracket, rate].
 * IRS Rev. Proc. 2026-35.
 */
export const FEDERAL_BRACKETS = {
  single: [
    [12_800, 0.1],
    [52_025, 0.12],
    [109_125, 0.22],
    [208_325, 0.24],
    [264_550, 0.32],
    [661_375, 0.35],
    [Infinity, 0.37],
  ],
  married: [
    [25_600, 0.1],
    [104_050, 0.12],
    [218_250, 0.22],
    [416_650, 0.24],
    [529_100, 0.32],
    [793_650, 0.35],
    [Infinity, 0.37],
  ],
};

/** Standard deduction, and the extra amount per household from age 65. */
export const STANDARD_DEDUCTION = {
  single: { base: 16_600, extraFrom65: 2_100 },
  married: { base: 33_200, extraFrom65: 3_400 },
};

/**
 * Income levels at which 50% and 85% of Social Security becomes taxable.
 * Set by law and never adjusted for inflation.
 */
export const BENEFIT_TAX_THRESHOLDS = {
  single: { half: 25_000, most: 34_000 },
  married: { half: 32_000, most: 44_000 },
};

/** Gain on a main home that is free of tax. Not adjusted for inflation. */
export const HOME_GAIN_EXCLUSION = { single: 250_000, married: 500_000 };

/** Income at which the 20% capital gains rate starts. */
export const CAPITAL_GAINS_20_START = { single: 563_200, married: 633_600 };

/** Income at which the 3.8% investment tax starts. Not adjusted for inflation. */
export const INVESTMENT_TAX_START = { single: 200_000, married: 250_000 };

/** Employee share of Social Security and Medicare payroll tax. */
export const PAYROLL_TAX = 0.0765;

/** Share of the full benefit paid by claiming age, for a full retirement age of 67. */
export const CLAIMING_FACTOR = {
  62: 0.7,
  63: 0.75,
  64: 0.8,
  65: 0.8667,
  66: 0.9333,
  67: 1,
  68: 1.08,
  69: 1.16,
  70: 1.24,
};

export const FULL_RETIREMENT_AGE = 67;

/** Monthly bend points of the 2027 Social Security benefit formula. */
export const BEND_POINTS = [1_340, 8_077];

/** Share of earnings replaced below, between and above the bend points. */
export const REPLACEMENT_RATES = [0.9, 0.32, 0.15];

/** Years of earnings that count, and the minimum needed to qualify. */
export const COUNTED_WORK_YEARS = 35;
export const MINIMUM_WORK_YEARS = 10;

/**
 * If Congress does nothing, 78% of benefits are payable once the retirement
 * trust fund runs out late in 2032. 2033 is the first full year affected.
 */
export const TRUST_FUND = { firstReducedYear: 2033, payableShare: 0.78 };

/** Years of life expectancy used for required withdrawals, from age 73. */
export const RMD_FIRST_TABLE_AGE = 73;
export const RMD_DIVISORS = [
  26.5, 25.5, 24.6, 23.7, 22.9, 22, 21.1, 20.2, 19.4, 18.5, 17.7, 16.8, 16, 15.2, 14.4, 13.7, 12.9,
  12.2, 11.5, 10.8, 10.1, 9.5, 8.9, 8.4, 7.8, 7.3, 6.8, 6.4, 6, 5.6, 5.2, 4.9, 4.6, 4.3, 4.1, 3.9,
  3.7, 3.5,
];

/** Federal default age curve for marketplace premiums, ages 21 to 64. */
export const PREMIUM_CURVE_FIRST_AGE = 21;
export const PREMIUM_CURVE = [
  1, 1, 1, 1, 1.004, 1.024, 1.048, 1.087, 1.119, 1.135, 1.159, 1.183, 1.198, 1.214, 1.222, 1.23,
  1.238, 1.246, 1.262, 1.278, 1.302, 1.325, 1.357, 1.397, 1.444, 1.5, 1.563, 1.635, 1.706, 1.786,
  1.865, 1.952, 2.04, 2.135, 2.23, 2.333, 2.437, 2.548, 2.603, 2.714, 2.81, 2.873, 2.952, 3,
];

export const MEDICARE_AGE = 65;

/** Median yearly cost of assisted living, CareScout 2025. */
export const ASSISTED_LIVING_YEARLY = 74_400;
export const ASSISTED_LIVING_YEARS = 3;

/** Yearly return lost to tax on savings held outside retirement accounts. */
export const TAXABLE_ACCOUNT_DRAG = 0.004;

/** Latest age the search for an earliest retirement age will try. */
export const LATEST_RETIREMENT_AGE = 80;

/** Yearly contribution limits. IRS Notice 2026-66. */
export const LIMITS = {
  k401: 25_500,
  k401From50: 34_000,
  ira: 7_500,
  iraFrom50: 8_600,
};

/** Pay allowed before Social Security holds back part of an early check. */
export const EARNINGS_TEST = 25_560;

/** Average monthly benefits, January 2027. */
export const AVERAGE_BENEFIT = { single: 2_170, married: 3_355 };
