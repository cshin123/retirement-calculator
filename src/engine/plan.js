import {
  ASSISTED_LIVING_YEARLY,
  ASSISTED_LIVING_YEARS,
  LATEST_RETIREMENT_AGE,
  PAYROLL_TAX,
  TAXABLE_ACCOUNT_DRAG,
  TRUST_FUND,
} from './constants.js';
import { yearlyHealthCost } from './health.js';
import { homeSale, mortgageAfter } from './home.js';
import { shareKeptAfterStopping, yearlyBenefit } from './socialSecurity.js';
import { filingStatus, incomeTax } from './tax.js';
import { earlyPenaltyRate, payTheYear, requiredWithdrawal } from './withdrawals.js';

/** @typedef {import('./types.js').Household} Household */
/** @typedef {import('./types.js').HousePlan} HousePlan */

/** A year counts as short when more than this many dollars go unpaid. */
const SHORT_TOLERANCE = 1;
const RULE_OF_55 = 55;

/** Turns a percentage return into growth above inflation. */
const realGrowth = (percent, inflation) => (1 + percent / 100) / (1 + inflation / 100) - 1;

/** The rates, ages and home sale that stay fixed for a whole plan. */
function setUp(household, housePlan) {
  const { age, infl } = household;
  const retireAge = Math.max(household.retire, age);
  const growth = {
    inflation: infl / 100,
    before: realGrowth(household.pre, infl),
    after: realGrowth(household.post, infl),
    home: realGrowth(household.hgrow, infl),
  };

  if (housePlan === 'keep') {
    return { retireAge, growth, sellAge: Infinity, sale: null, cashFromHome: 0 };
  }
  const sellAge = household.sellAuto ? retireAge : Math.max(household.sell, age);
  const years = sellAge - age;
  const sale = homeSale(household, years);
  const newHome = housePlan === 'down' ? household.nprice * (1 + growth.home) ** years : 0;
  return { retireAge, growth, sellAge, sale, cashFromHome: sale.net - newHome };
}

/** Grows the accounts up to retirement day. */
function saveUntilRetirement(household, { retireAge, growth, sellAge, cashFromHome }) {
  const savings = {
    preTax: household.k401,
    roth: household.roth,
    other: household.other,
    house: 0,
    ira: Math.min(household.ira, household.k401),
    rothPaidIn: Math.min(household.rbasis, household.roth),
  };
  const years = [];

  for (let age = household.age; age < retireAge; age++) {
    if (age === sellAge) savings.house += cashFromHome;
    const balance = savings.preTax + savings.roth + savings.other + savings.house;
    years.push({ age, balance: Math.max(0, balance), working: true });

    const grow = 1 + growth.before;
    const growTaxed = grow - TAXABLE_ACCOUNT_DRAG;
    savings.preTax = savings.preTax * grow + household.k401c * 12;
    savings.roth = savings.roth * grow + household.rothc * 12;
    savings.other = savings.other * growTaxed + household.otherc * 12;
    savings.house *= growTaxed;
    savings.ira *= grow;
    // What was paid in doesn't grow, so inflation shrinks it in today's dollars.
    savings.rothPaidIn = savings.rothPaidIn / (1 + growth.inflation) + household.rothc * 12;
  }
  return { savings, years };
}

/** Yearly housing cost at an age, in today's dollars. */
function yearlyHousing(household, housePlan, { sellAge, growth }, age) {
  if (age >= sellAge) return (housePlan === 'down' ? household.ncost : household.rent) * 12;
  const years = age - household.age;
  const mortgage = mortgageAfter(household, years).paidNextYear / (1 + growth.inflation) ** years;
  return household.hcost * 12 + mortgage;
}

/**
 * Lives off the savings from retirement to the end age.
 *
 * @param {boolean} [stopWhenShort] Skip the rest once the money runs out.
 */
function spendInRetirement(household, housePlan, setup, start, stopWhenShort = false) {
  const { retireAge, growth, sellAge, cashFromHome } = setup;
  const { age: ageNow, end, state, stress = {} } = household;
  const filing = filingStatus(household.status);
  const thisYear = new Date().getFullYear();
  const requiredFrom = thisYear - ageNow >= 1960 ? 75 : 73;
  const claimAge = household.claim === 'now' ? 0 : Number(household.claim);
  const fullBenefit = yearlyBenefit(household, retireAge);

  let { cash, preTax, roth, ira, rothPaidIn } = start;
  let shortAge = null;
  const years = [];

  for (let age = retireAge; age <= end; age++) {
    const elapsed = age - ageNow;
    const priceLevel = (1 + growth.inflation) ** elapsed;

    if (age === sellAge) cash += cashFromHome;
    // A pricier new home can leave a debt, which is paid like any other bill.
    const debt = Math.max(0, -cash);
    cash = Math.max(0, cash);
    const balance = cash + preTax + roth;

    const fundIsShort = stress.benefitCut && thisYear + elapsed >= TRUST_FUND.firstReducedYear;
    const benefits =
      age >= claimAge ? fullBenefit * (fundIsShort ? TRUST_FUND.payableShare : 1) : 0;
    const pension = age >= household.penage ? household.pension * 12 : 0;
    const wages = age < household.partend ? household.part * 12 : 0;
    const income = benefits + pension + wages;

    const inCare = stress.assistedLiving && age > end - ASSISTED_LIVING_YEARS;
    const need =
      household.spend * 12 +
      yearlyHousing(household, housePlan, setup, age) +
      yearlyHealthCost(household, age) +
      debt +
      (inCare ? ASSISTED_LIVING_YEARLY : 0);

    const penaltyRate = earlyPenaltyRate(age);
    const penaltyFree = penaltyRate && retireAge >= RULE_OF_55 ? Math.max(0, preTax - ira) : 0;
    const penalty = (taxed, growthTaken) =>
      penaltyRate * (Math.max(0, taxed - penaltyFree) + growthTaken);
    const netIncome = (taxed, growthTaken) =>
      income -
      wages * PAYROLL_TAX +
      taxed +
      growthTaken -
      incomeTax({
        filing,
        ordinaryIncome: taxed + growthTaken + pension + wages,
        benefits,
        age,
        stateRate: state,
        priceLevel,
      }) -
      penalty(taxed, growthTaken);

    const { taken, missing } = payTheYear({
      need,
      balances: { cash, preTax, roth },
      required: requiredWithdrawal(preTax, age, requiredFrom),
      penaltyRate,
      penaltyFree,
      rothPaidIn,
      netIncome,
    });

    if (missing > SHORT_TOLERANCE && shortAge === null) {
      shortAge = age;
      if (stopWhenShort) break;
    }

    if (!stopWhenShort) {
      const gross = income + taken.preTax + taken.rothGrowth;
      const taxes = gross - netIncome(taken.preTax, taken.rothGrowth);
      years.push({
        age,
        balance,
        working: false,
        moneyOut: need + taxes - missing,
        taxes,
        income,
        penalty: penalty(taken.preTax, taken.rothGrowth),
      });
    }

    const grow = 1 + growth.after;
    preTax = (preTax - taken.preTax) * grow;
    ira = Math.min(ira * grow, preTax);
    roth = (roth - taken.rothFree - taken.rothGrowth) * grow;
    rothPaidIn = Math.max(0, rothPaidIn - taken.rothFree) / (1 + growth.inflation);
    cash = (cash - taken.cash) * (grow - TAXABLE_ACCOUNT_DRAG);
  }
  return { shortAge, years };
}

/** Starting balances for retirement, with savings scaled up or down. */
function startingBalances(savings, total) {
  const have = savings.preTax + savings.roth + savings.other;
  // With nothing saved, assume the target would be built in a 401(k).
  if (have === 0) return { preTax: total, roth: 0, cash: savings.house, ira: 0, rothPaidIn: 0 };
  const scale = total / have;
  return {
    preTax: savings.preTax * scale,
    roth: savings.roth * scale,
    cash: savings.other * scale + savings.house,
    ira: Math.min(savings.ira, savings.preTax) * scale,
    rothPaidIn: Math.min(savings.rothPaidIn, savings.roth) * scale,
  };
}

/** Smallest savings on retirement day that last to the end. */
function savingsNeeded(lastsWith) {
  if (lastsWith(0)) return 0;
  let low = 0;
  let high = 100_000;
  while (!lastsWith(high) && high < 1e9) high *= 2;
  for (let i = 0; i < 26; i++) {
    const middle = (low + high) / 2;
    if (lastsWith(middle)) high = middle;
    else low = middle;
  }
  return high;
}

/** Value of the home, less any mortgage, at the end age. */
function homeEquityAtEnd(household, housePlan, growth) {
  const years = household.end - household.age;
  if (housePlan === 'rent') return 0;
  if (housePlan === 'down') return household.nprice * (1 + growth.home) ** years;
  const owed = mortgageAfter(household, years).balance / (1 + growth.inflation) ** years;
  return household.home * (1 + growth.home) ** years - owed;
}

/**
 * Works out a full plan for one retirement age and one choice about the house.
 *
 * @param {Household} household
 * @param {HousePlan} housePlan
 */
export function runPlan(household, housePlan) {
  const setup = setUp(household, housePlan);
  const { savings, years: workingYears } = saveUntilRetirement(household, setup);
  const have = savings.preTax + savings.roth + savings.other;
  const spendFrom = (total, stopWhenShort) =>
    spendInRetirement(household, housePlan, setup, startingBalances(savings, total), stopWhenShort);

  const need = savingsNeeded((total) => spendFrom(total, true).shortAge === null);
  const { shortAge, years } = spendFrom(have, false);
  return {
    retireAge: setup.retireAge,
    yearsToRetirement: setup.retireAge - household.age,
    need,
    have,
    gap: have - need,
    shortAge,
    years: [...workingYears, ...years],
    penalties: years.reduce((sum, year) => sum + year.penalty, 0),
    benefitShareKept: shareKeptAfterStopping(household, setup.retireAge),
    sale: setup.sale,
    cashFromHome: setup.cashFromHome,
    homeEquity: homeEquityAtEnd(household, housePlan, setup.growth),
  };
}

/**
 * Whether the money lasts to the end age. Much faster than `runPlan`.
 *
 * @param {Household} household
 * @param {HousePlan} housePlan
 */
export function moneyLasts(household, housePlan) {
  const setup = setUp(household, housePlan);
  const { savings } = saveUntilRetirement(household, setup);
  const have = savings.preTax + savings.roth + savings.other;
  const start = startingBalances(savings, have);
  return spendInRetirement(household, housePlan, setup, start, true).shortAge === null;
}

/**
 * First age from now to 80 at which the money lasts, or null.
 *
 * @param {Household} household
 * @param {HousePlan} housePlan
 */
export function earliestAge(household, housePlan) {
  const latest = Math.min(LATEST_RETIREMENT_AGE, household.end - 1);
  for (let retire = household.age; retire <= latest; retire++) {
    if (moneyLasts({ ...household, retire }, housePlan)) return retire;
  }
  return null;
}
