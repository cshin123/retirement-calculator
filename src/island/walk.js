import { dollars, roundForDisplay } from '../format.js';

const money = (amount) => dollars(roundForDisplay(amount));

function yearInWords(year, { scene, household }) {
  if (year.working) {
    const saved = household.k401c + household.rothc + household.otherc;
    return `Still working, and putting away ${dollars(saved)} a month.`;
  }
  const comesIn = year.income ? `${money(year.income)} comes in` : 'nothing comes in yet';
  const flow = `This year ${money(year.moneyOut)} goes out and ${comesIn}.`;
  if (year.age === scene.retireAge) return `Retirement day. ${flow}`;
  if (year.age >= scene.lastAge) {
    return `You’ve reached the lighthouse, and the money lasted. ${flow}`;
  }
  return flow;
}

/** Adds what a sign says while the walker passes it, or just before while still working. */
function withSign(text, year, walk, { scene }, signs) {
  if (year.age >= scene.lastAge) return text;
  const passing = signs.find(({ age }) => walk >= age - 0.01 && walk < age + 1.5);
  if (passing && year.age !== scene.retireAge) return `${passing.say} ${text}`;
  const ahead = signs.find(({ age }) => age > walk);
  const isSoon = year.working && ahead && ahead.age < scene.retireAge && ahead.age - walk < 3;
  return isSoon ? `${text} ${ahead.say}` : text;
}

/**
 * What to say at one point on the walk.
 *
 * @param {import('./plans.js').IslandPlan} plan
 * @param {ReturnType<typeof import('./plans.js').milestones>} signs
 * @param {number} walk The walker's age, with a fraction for part of a year.
 */
export function walkInWords(plan, signs, walk) {
  const { scene, result } = plan;
  const age = Math.min(Math.floor(walk + 0.001), scene.lastAge);
  const year = result.years.find((y) => y.age === age) ?? result.years.at(-1);
  if (result.shortAge !== null && age >= result.shortAge) {
    const income = money(year.income ?? 0);
    return {
      age,
      balance: '$0',
      text: `The savings are gone. What still comes in is ${income} a year.`,
    };
  }
  const now = { ...year, age };
  const text = withSign(yearInWords(now, plan), now, walk, plan, signs);
  return { age, balance: money(year.balance), text };
}
