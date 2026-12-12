import type { PortfolioValuePoint } from '@actual-app/core/types/models';

// An investment account's off-budget tracking account (W5.1 M2): what its
// budget rows should be, from the value history. Pure.

export type TrackingRows = {
  /** The first snapshot's value, dated on its day: the Starting Balance. */
  opening: { date: string; minor: bigint };
  /**
   * One row per month whose value changed: its closing value less the
   * previous close (the first month: less the opening), dated on the
   * month's closing point. Months with no change have none.
   */
  months: Array<{ month: string; date: string; minor: bigint }>;
  /** The latest value: the opening plus every month. */
  latest: bigint;
};

/** The tracking rows for a value history, oldest point first. */
export function trackingRows(
  points: readonly PortfolioValuePoint[],
): TrackingRows | null {
  if (points.length === 0) return null;
  const [first] = points;
  // Each month's closing point: the last one dated in it.
  const closes = new Map<string, PortfolioValuePoint>();
  for (const point of points) closes.set(point.date.slice(0, 7), point);
  const months: TrackingRows['months'] = [];
  let previous = BigInt(first.value.minor);
  for (const [month, close] of closes) {
    const value = BigInt(close.value.minor);
    if (value !== previous) {
      months.push({ month, date: close.date, minor: value - previous });
    }
    previous = value;
  }
  return {
    opening: { date: first.date, minor: BigInt(first.value.minor) },
    months,
    latest: previous,
  };
}
