import type { PortfolioValuePoint } from '@actual-app/core/types/models';

// An investment account's off-budget tracking account (W5.1 M2): what its
// budget rows should be, from the value history. Pure.

export type TrackingMonth = {
  month: string;
  date: string;
  /** The change in hundredths' minor units; 0 for an incomplete month. */
  minor: bigint;
  /**
   * No point in the month has every holding valued: its change is unknown,
   * so the month is held (`value-incomplete`) rather than written as a
   * market move.
   */
  incomplete: boolean;
};

export type TrackingRows = {
  /** The first complete value, dated on its day: the Starting Balance. */
  opening: { date: string; minor: bigint };
  /**
   * Every month from the opening's with a point, oldest first: its last
   * complete value less the previous month's (the first month: less the
   * opening), dated on that point. A month with no change has a row of 0,
   * so a row written earlier is set back to 0.
   */
  months: TrackingMonth[];
  /** The latest complete value: the opening plus every month. */
  latest: bigint;
  /** The latest point has holdings with no value. */
  incomplete: boolean;
};

const isComplete = (point: PortfolioValuePoint) => point.unknownValues === 0;

/**
 * The tracking rows for a value history, oldest point first: null with no
 * point, `value-incomplete` when no point has every holding valued.
 */
export function trackingRows(
  points: readonly PortfolioValuePoint[],
): TrackingRows | 'value-incomplete' | null {
  if (points.length === 0) return null;
  const start = points.findIndex(isComplete);
  if (start === -1) return 'value-incomplete';
  const first = points[start];
  const byMonth = new Map<string, PortfolioValuePoint[]>();
  for (const point of points.slice(start)) {
    const month = point.date.slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), point]);
  }
  const months: TrackingMonth[] = [];
  let previous = BigInt(first.value.minor);
  for (const [month, inMonth] of byMonth) {
    const close = inMonth.filter(isComplete).at(-1);
    if (!close) {
      months.push({
        month,
        date: inMonth[inMonth.length - 1].date,
        minor: 0n,
        incomplete: true,
      });
      continue;
    }
    const value = BigInt(close.value.minor);
    months.push({
      month,
      date: close.date,
      minor: value - previous,
      incomplete: false,
    });
    previous = value;
  }
  return {
    opening: { date: first.date, minor: BigInt(first.value.minor) },
    months,
    latest: previous,
    incomplete: !isComplete(points[points.length - 1]),
  };
}
