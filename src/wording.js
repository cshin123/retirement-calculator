import {
  dollars,
  roundForDisplay,
  roundToThousand,
  shortDollars,
  shortfall,
  yearCount,
} from './format.js';

export const PLAN_NAMES = {
  keep: 'Keep the house',
  down: 'Sell and buy smaller',
  rent: 'Sell and rent',
};

const PLAN_PHRASES = {
  keep: 'keeping the house',
  down: 'selling to buy smaller',
  rent: 'selling to rent',
};

const PLAN_SUBJECTS = {
  keep: 'Keeping the house',
  down: 'Selling and buying smaller',
  rent: 'Selling and renting',
};

/** "at 62", or "now" for someone retiring today. */
export const retiringWhen = (result) =>
  result.yearsToRetirement ? `at ${result.retireAge}` : 'now';

/** How a plan compares with what it needs, such as "$45K short". */
export function gapText(result) {
  const short = shortfall(result);
  if (result.gap >= 0) return `${shortDollars(Math.max(0, -short))} to spare`;
  return short > 0 ? `${shortDollars(short)} short` : 'Just short';
}

export const lastsText = (result, end) =>
  result.shortAge === null ? `Lasts past ${end}` : `Runs out at ${result.shortAge}`;

export function earliestText(earliest, age) {
  if (earliest === null) return 'Not by 80';
  return earliest === age ? 'Retire now' : `Retire at ${earliest}`;
}

function earliestHeadline({ household, earliest, canRetireNow, saferAge }, phrase) {
  const { end } = household;
  if (earliest === null) {
    return {
      label: 'The soonest you can retire',
      answer: 'Not by 80 yet',
      explanation:
        `On these numbers, ${phrase}, the money wouldn’t last to ${end}. ` +
        'The steps below show what would change that.',
    };
  }

  let safer = 'It still works if returns come in a point lower every year.';
  if (saferAge === null) {
    safer = 'If returns came in a point lower every year, no age up to 80 would work.';
  } else if (saferAge > earliest) {
    safer =
      `To be safer, plan on ${saferAge}. ` +
      'That still works if returns come in a point lower every year.';
  }

  if (canRetireNow) {
    return {
      label: 'Good news',
      answer: 'You can retire now',
      explanation: `Your money should last to ${end}, ${phrase}. ${safer}`,
    };
  }
  return {
    label: 'The soonest you can retire',
    answer: `At ${earliest}`,
    explanation: `That’s the earliest your money should last to ${end}, ${phrase}. ${safer}`,
  };
}

function chosenAgeHeadline({ household, earliest, result, ifReturnsLower }, phrase) {
  const { end } = household;
  const label = `Retiring ${retiringWhen(result)}`;
  const short = shortfall(result);

  if (result.gap >= 0) {
    const isRisky = ifReturnsLower.gap < 0;
    const risk = isRisky ? ' If returns came in a point lower every year, it wouldn’t.' : '';
    const sooner =
      earliest !== null && earliest < result.retireAge
        ? ` The earliest that works is ${earliest}.`
        : '';
    return {
      label,
      answer: isRisky ? 'Yes, with some risk' : 'Yes, it lasts',
      explanation:
        `The money should last to ${end}, ${phrase}, with about ` +
        `${dollars(Math.max(0, -short))} to spare.${risk}${sooner}`,
    };
  }

  const amount = short > 0 ? `about ${dollars(short)}` : 'less than $1,000';
  const works =
    earliest === null ? 'No age up to 80 works yet.' : `The earliest that works is ${earliest}.`;
  return {
    label,
    answer: result.have / result.need >= 0.9 ? 'Almost there' : 'Not yet',
    explanation:
      `You’d be ${amount} short, ${phrase}. ` +
      `The money would run out at ${result.shortAge ?? end}. ${works}`,
  };
}

/**
 * The answer at the top of the page.
 *
 * @param {import('./analysis.js').Analysis} analysis
 */
export function headline(analysis) {
  const phrase = analysis.ownsHome ? PLAN_PHRASES[analysis.housePlan] : 'renting';
  return analysis.picksEarliest
    ? earliestHeadline(analysis, phrase)
    : chosenAgeHeadline(analysis, phrase);
}

/** The assumptions behind the answer, in one or two sentences. */
export function assumptionsInWords({ household, result }) {
  const { pre, post, infl, end } = household;
  const growth = result.yearsToRetirement
    ? `savings grow ${pre}% a year until you retire and ${post}% after`
    : `savings grow ${post}% a year`;
  return `Assumes ${growth}, prices rise ${infl}% a year, and you live to ${end}.`;
}

/** The small print under the sliders. */
export function targetDetail({ household, result, ifReturnsLower, ifReturnsHigher }) {
  const short = (amount) => shortDollars(roundForDisplay(amount));
  const years = result.yearsToRetirement;
  const range =
    `In today’s dollars. The number could be ${short(ifReturnsHigher.need)} to ` +
    `${short(ifReturnsLower.need)} if returns are a point better or worse.`;
  if (!years || !result.need) return range;
  const later = short(result.need * (1 + household.infl / 100) ** years);
  return `${range} With inflation, it will read as about ${later} on a statement in ${yearCount(years)}.`;
}

/**
 * One or two sentences on which house plan does best.
 *
 * @param {import('./analysis.js').PlanComparison} comparison
 * @param {number} age
 */
export function compareInWords(comparison, age) {
  // Two plans that never work give NaN here, so the gap decides between them.
  const ranked = [...comparison].sort(
    (a, b) => (a.earliest ?? Infinity) - (b.earliest ?? Infinity) || b.result.gap - a.result.gap,
  );

  const best = ranked[0];
  const worst = ranked.at(-1);
  const bestName = PLAN_SUBJECTS[best.plan];
  const worstName = PLAN_SUBJECTS[worst.plan];

  if (best.earliest === null) {
    return `None of these works by 80 yet, but ${bestName.toLowerCase()} gets closest.`;
  }
  const trade = best.plan === 'keep' ? '' : ' The trade is less home equity later on.';
  if (best.earliest !== worst.earliest) {
    const when = best.earliest === age ? 'right now' : `at ${best.earliest}`;
    const others =
      worst.earliest === null ? 'doesn’t get there by 80' : `takes until ${worst.earliest}`;
    return `${bestName} gets you there soonest, ${when}. ${worstName} ${others}.${trade}`;
  }
  const lead = best.result.gap - worst.result.gap;
  if (lead <= 5_000) return 'All three come out about even.';
  return (
    `All three work at the same age, but ${bestName.toLowerCase()} leaves about ` +
    `${dollars(roundToThousand(lead))} more than ${worstName.toLowerCase()}.${trade}`
  );
}

/** Heading and note above the list of steps to try. */
export function stepsHeading({ picksEarliest, canRetireNow, earliest, result }) {
  const undo = 'Tap one to try it, and Undo to put it back.';
  if (picksEarliest && !canRetireNow) {
    return {
      title: earliest === null ? 'What would make it work' : 'How to retire sooner',
      note: `Longer bars get you there sooner. ${undo} You can combine them.`,
      empty:
        'No single step moves it by a full year. Try combining a few with the sliders at the top.',
    };
  }
  if (result.gap < 0) {
    return {
      title: `How to make ${result.retireAge} work`,
      note: `Each bar shows how much of the gap it closes. ${undo}`,
      empty: '',
    };
  }
  return {
    title: 'What you could afford',
    note: `You have some room. ${undo}`,
    empty: 'There isn’t much slack, so this plan is about right as it is.',
  };
}

/** What to ask someone you're helping. */
export const QUESTIONS_TO_SEND = [
  'Your age, whether you’re married, and any age you’re hoping to retire',
  'What’s in your 401(k), any traditional IRA, your Roth IRA, and other savings',
  'What goes into each one every month, including your employer’s match',
  'What you’d expect to spend each month in retirement, leaving out housing and health care',
  'Your Social Security estimate at 67, from ssa.gov/myaccount, and how many years you’ve worked',
  'Any pension: how much a month, and from what age',
  'What your home is worth, and what’s left on the mortgage (balance, payment, rate)',
  'What you paid for the home, plus big improvements',
  'Whether you’d buy smaller or rent if you sold, and rough costs',
  'Which state you’ll live in',
];

export const questionsAsText = () =>
  'To work out how soon you can retire, can you send me these? Rough figures are fine.\n\n' +
  QUESTIONS_TO_SEND.map((question, index) => `${index + 1}. ${question}`).join('\n');

/** The results as plain text, for pasting into a message. */
export function resultsAsText(analysis, comparison, hasExamples) {
  const { household, ownsHome, result } = analysis;
  const note = hasExamples ? ' (some figures are still examples)' : '';
  const plans = comparison.map(({ plan, result: other, earliest }) => {
    const name = ownsHome ? PLAN_NAMES[plan] : 'Renting';
    return (
      `${name}: earliest age ${earliest ?? 'is past 80'}. At ${other.retireAge} it needs ` +
      `${dollars(roundForDisplay(other.need))}, ${gapText(other)}.`
    );
  });
  return [
    `Retirement estimate${note}`,
    `Planning to age ${household.end}, in today’s dollars`,
    `If you retire ${retiringWhen(result)}, you’d have: ${dollars(roundForDisplay(result.have))}`,
    '',
    ...plans,
    '',
    assumptionsInWords(analysis),
    'An educational estimate, not financial advice.',
  ].join('\n');
}
