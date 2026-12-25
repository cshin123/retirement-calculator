/**
 * Everything the model needs to know about a household. Money is in today's
 * dollars, rates are percentages (6 means 6%), and the names match the ids of
 * the boxes on the page.
 *
 * @typedef {object} Household
 * @property {'s'|'m'} status Single or married.
 * @property {number} age
 * @property {number} retire Retirement age.
 * @property {number} end Last age the money has to cover.
 * @property {number} k401 Pre-tax savings: 401(k), 403(b) and traditional IRA.
 * @property {number} ira Part of `k401` that is in an IRA.
 * @property {number} roth
 * @property {number} rbasis Part of `roth` that was paid in, not growth.
 * @property {number} other Savings outside retirement accounts.
 * @property {number} k401c Monthly saving into `k401`, with employer match.
 * @property {number} rothc Monthly saving into `roth`.
 * @property {number} otherc Monthly saving into `other`.
 * @property {number} spend Monthly spending, without housing, health or tax.
 * @property {number} h1 Monthly health cost per person before 65, at age 60.
 * @property {number} h2 Monthly health cost per person from 65.
 * @property {number} ss Monthly Social Security at 67, or the current check.
 * @property {string} claim Claiming age, or `'now'` if already claimed.
 * @property {number} yrs Years worked so far.
 * @property {number} part Monthly part-time pay after retiring.
 * @property {number} partend Age at which part-time work ends.
 * @property {number} pension Monthly pension.
 * @property {number} penage Age at which the pension starts.
 * @property {number} home Home value.
 * @property {number} mbal Mortgage balance.
 * @property {number} mpay Monthly mortgage payment.
 * @property {number} rate Mortgage rate.
 * @property {number} hcost Monthly property tax, insurance and upkeep.
 * @property {number} basis Price paid for the home, plus improvements.
 * @property {number} sell Age at which the home is sold.
 * @property {boolean} [sellAuto] Sell on the day of retirement instead.
 * @property {number} scost Selling and moving costs, as a share of the price.
 * @property {number} nprice Price of a smaller home.
 * @property {number} ncost Monthly tax, insurance and upkeep of that home.
 * @property {number} rent Monthly rent after selling.
 * @property {number} pre Yearly return before retiring.
 * @property {number} post Yearly return in retirement.
 * @property {number} infl Inflation.
 * @property {number} hx Extra yearly growth of health costs.
 * @property {number} hgrow Yearly growth of home value.
 * @property {number} state State income tax rate.
 * @property {Stress} [stress] Things going wrong, for the risk comparison.
 */

/**
 * @typedef {object} Stress
 * @property {boolean} [benefitCut] Social Security is cut when its fund runs out.
 * @property {boolean} [assistedLiving] Assisted living in the last years.
 * @property {number} [earlyHealthFactor] Multiplier on health costs before 65.
 */

/** @typedef {'keep'|'down'|'rent'} HousePlan Keep, sell and buy smaller, or sell and rent. */

export {};
