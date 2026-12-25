/** Dollars in full, such as $1,234 or −$50. */
export function dollars(amount) {
  const sign = amount < 0 ? '−' : '';
  return `${sign}$${Math.round(Math.abs(amount)).toLocaleString('en-US')}`;
}

/** Dollars in short form, such as $1.23M or $45K. */
export function shortDollars(amount) {
  const sign = amount < 0 ? '−' : '';
  const size = Math.abs(amount);
  if (size >= 999_500) return `${sign}$${(size / 1e6).toFixed(2).replace(/0$/, '')}M`;
  if (size >= 1_000) return `${sign}$${Math.round(size / 1e3)}K`;
  return dollars(amount);
}

export const roundToThousand = (amount) => Math.round(amount / 1_000) * 1_000;

/** Rounds to thousands, or to hundreds for small amounts. */
export const roundForDisplay = (amount) =>
  Math.abs(amount) >= 10_000 ? roundToThousand(amount) : Math.round(amount / 100) * 100;

/**
 * How far short a plan is, using the rounded figures on screen so that they
 * always add up. Negative means money to spare.
 */
export const shortfall = (result) => roundForDisplay(result.need) - roundForDisplay(result.have);

export const yearCount = (count) => `${count} year${count === 1 ? '' : 's'}`;

/** Makes text safe to place in HTML. */
export const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
