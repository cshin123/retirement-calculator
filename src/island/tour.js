/**
 * What the narrator says on the way around the island.
 *
 * @typedef {object} TourLine
 * @property {number} at Seconds since the gate started to open.
 * @property {number} seconds How long the words stay on the screen.
 * @property {string} id The recording's name in `assets/`.
 * @property {string} text The same words, for the screen.
 */

/**
 * @param {{lasts: boolean, ownsHome: boolean}} plan `lasts` is whether the money makes it to
 *   the end of the plan.
 * @returns {TourLine[]}
 */
export function tourLines({ lasts, ownsHome }) {
  const lines = [
    {
      at: 18.4,
      seconds: 5.2,
      id: 'hiker',
      text: 'This is you, at the start of the trail. Every step is a little more of your life.',
    },
    {
      at: 24.4,
      seconds: 4.6,
      id: 'mountain',
      text: 'The mountain is your savings. The higher it climbs, the more you have.',
    },
    lasts
      ? {
          at: 29.8,
          seconds: 5,
          id: 'lighthouse-reached',
          text: 'The lighthouse is where your plan ends. And your money makes it all the way there.',
        }
      : {
          at: 29.8,
          seconds: 5.6,
          id: 'lighthouse-missed',
          text: 'The lighthouse is where your plan ends. Right now, the money runs out before you get there.',
        },
  ];
  // A renter's home on the island isn't theirs to sell.
  if (ownsHome) {
    lines.push({
      at: 35.8,
      seconds: 4.4,
      id: 'house',
      text: 'And this is home. Keep it, or sell it, and see what changes.',
    });
  }
  return lines;
}
