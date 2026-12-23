import type {
  PortfolioDailyValue,
  PortfolioMoney,
  PortfolioValuePoint,
} from '@actual-app/core/types/models';

// An investment account's off-budget tracking account (W5.1 M2): what its
// budget rows should be, from the value history. Pure.

export type TrackingMonth = {
  month: string;
  date: string;
  /** The change in minor units; 0 for a month with no complete point. */
  minor: bigint;
  /**
   * The latest month, while no point in it has every holding valued: its
   * change is unknown, so it is held (`value-incomplete`) until one does.
   * An earlier such month is written as 0, never held: its change is in
   * the next month's.
   */
  incomplete: boolean;
};

export type TrackingRows = {
  /** The first complete value, dated on its day: the Starting Balance. */
  opening: { date: string; minor: bigint };
  /**
   * Every month from the opening's with a point, oldest first: its last
   * complete value less the previous month's close (the first month: less
   * the opening), dated on that point. A month with no change, or a past
   * month with no complete point, has a row of 0, so a row written earlier
   * is set back to 0. The rows always add up to `latest`.
   */
  months: TrackingMonth[];
  /** The latest complete value: the opening plus every month. */
  latest: bigint;
  /** The latest point has holdings with no value. */
  incomplete: boolean;
};

/** Every holding valued, so the value is known. */
function isComplete(
  point: PortfolioValuePoint,
): point is PortfolioValuePoint & { value: PortfolioMoney } {
  return point.unknownValues === 0 && point.value !== null;
}

/**
 * The days a month's row is worked out from, so a reader can tell the row
 * apart by day: the complete points only.
 */
export function dailyValues(
  points: readonly PortfolioValuePoint[],
): PortfolioDailyValue[] {
  return points
    .filter(isComplete)
    .map(({ date, value }) => ({ date, minor: value.minor }));
}

/**
 * The tracking rows for a value history, oldest point first: null with no
 * point, `value-incomplete` when no point has every holding valued.
 */
export function trackingRows(
  points: readonly PortfolioValuePoint[],
): TrackingRows | 'value-incomplete' | null {
  if (points.length === 0) return null;
  const first = points.find(isComplete);
  if (!first) return 'value-incomplete';
  const start = points.indexOf(first);
  const byMonth = new Map<string, PortfolioValuePoint[]>();
  for (const point of points.slice(start)) {
    const month = point.date.slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), point]);
  }
  const months: TrackingMonth[] = [];
  let previous = BigInt(first.value.minor);
  const latestMonth = [...byMonth.keys()].at(-1);
  for (const [month, inMonth] of byMonth) {
    const close = inMonth.filter(isComplete).at(-1);
    if (!close) {
      months.push({
        month,
        date: inMonth[inMonth.length - 1].date,
        minor: 0n,
        incomplete: month === latestMonth,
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
