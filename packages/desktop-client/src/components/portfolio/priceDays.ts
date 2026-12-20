import type { PortfolioClose } from '@actual-app/core/types/models';

import type { ValuePoint } from './valueSplit';

// The closes kept for a holding, read as days and as a line (W5.1). Pure.

const DAY_MS = 86_400_000;

/**
 * Whether a weekday falls between two days (YYYY-MM-DD), so that a change
 * from the close of `older` to `newer` covers more than one trading day. A
 * market holiday between them is not known here, and counts as a day.
 */
export function hasWeekdayBetween(older: string, newer: string): boolean {
  for (
    let time = Date.parse(older) + DAY_MS;
    time < Date.parse(newer);
    time += DAY_MS
  ) {
    const weekday = new Date(time).getUTCDay();
    if (weekday !== 0 && weekday !== 6) return true;
  }
  return false;
}

/**
 * The closes as a line, the oldest first, in units of the finest scale
 * among them: `scale` says which. Only closes in `code` are drawn.
 */
export function closeLine(
  closes: readonly PortfolioClose[],
  code: string,
): { points: ValuePoint[]; scale: number } {
  const kept = closes.filter(({ price }) => price.code === code);
  const scale = Math.max(0, ...kept.map(({ price }) => price.scale));
  const points = kept
    .map(({ day, price }) => ({
      date: day,
      value: BigInt(price.units) * 10n ** BigInt(scale - price.scale),
      putIn: null,
    }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { points, scale };
}
