import { rangeStart } from '@actual-app/core/shared/wealth/wealthModel';
import type {
  MarketHistoryRange,
  PortfolioHistoryPoint,
} from '@actual-app/core/types/models';

// The value over time, and what made it change (W5.1). Pure.

export const PORTFOLIO_RANGES = [
  '1M',
  '3M',
  '6M',
  'YTD',
  '1Y',
  '5Y',
  'All',
] as const;
export type PortfolioRange = (typeof PORTFOLIO_RANGES)[number];
/** The ranges of the value chart, which has a point for each day read. */
export const VALUE_RANGES = ['1W', ...PORTFOLIO_RANGES] as const;
export type ValueRange = (typeof VALUE_RANGES)[number];
/** With the latest session, for holdings that have prices during the day. */
export const DAY_AND_VALUE_RANGES = ['1D', ...VALUE_RANGES] as const;

/**
 * The first day of a range that ends on `today`, but not before `earliest`
 * (the first day known; null when nothing is). `YTD` starts on January 1.
 */
export function portfolioRangeStart(
  range: ValueRange,
  today: string,
  earliest: string | null,
): string {
  let start: string;
  if (range === 'YTD') {
    start = `${today.slice(0, 4)}-01-01`;
  } else if (range === '5Y') {
    const monthDay = today.slice(4) === '-02-29' ? '-02-28' : today.slice(4);
    start = `${Number(today.slice(0, 4)) - 5}${monthDay}`;
  } else {
    return rangeStart(range, today, earliest);
  }
  const first = earliest ?? today;
  return start < first ? first : start;
}

/** The market-data history range a chart range asks for. */
export const MARKET_RANGES = {
  '1M': '1m',
  '3M': '3m',
  '6M': '6m',
  YTD: 'ytd',
  '1Y': '1y',
  '5Y': '5y',
  All: 'max',
} as const satisfies Record<PortfolioRange, MarketHistoryRange>;

export type ValuePoint = {
  date: string;
  value: bigint | null;
  /** The value at the first checkpoint plus the money put in since. */
  putIn: bigint | null;
  /**
   * A holding had no value that day, so the sum of the others would be a
   * dip that never happened: `value` is null.
   */
  isPartial?: boolean;
};

/** A day marked on a chart's line: a buy or a sale, named in its tooltip. */
export type ChartMark = { date: string; kind: 'buy' | 'sell'; label: string };

/** A last read older than this many days says so. */
const STALE_AFTER_DAYS = 5;

/** Whether the last read, on `last`, is too old to be today's figures. */
export function isStale(last: string, today: string): boolean {
  return Date.parse(today) - Date.parse(last) > STALE_AFTER_DAYS * 86_400_000;
}

export type ValueSplit = {
  from: string;
  to: string;
  /** Null when it is not known how much of the change was put in. */
  parts: {
    market: bigint;
    added: bigint;
    /** The first value of accounts that were connected since. */
    started: bigint;
  } | null;
};

/**
 * The points of the range, counted back from `today`. The first is the value
 * held when it began. With no read since then, it is the last one.
 */
export function pointsInRange<
  Point extends { date: string; addedSince?: string | null },
>(points: readonly Point[], range: ValueRange, today: string): Point[] {
  const first = points.at(0);
  const last = points.at(-1);
  if (!first || !last) return [];
  const start = portfolioRangeStart(range, today, first.date);
  const after = points.findIndex(({ date }) => date > start);
  if (after === -1) return [last];
  const held = points[Math.max(after - 1, 0)];
  return [
    { ...held, date: start },
    ...points
      .slice(after)
      .map(point =>
        point.addedSince === held.date
          ? { ...point, addedSince: start }
          : point,
      ),
  ];
}

type Checkpoint = {
  index: number;
  /** Since the checkpoint before; zero on the first. */
  added: bigint;
  started: bigint;
};

/**
 * The days that can be compared, oldest first, up to the last day whose
 * activity is known: each counts its money from the one before (`addedSince`).
 * They start after the last day that could not be followed back: a lost
 * record, an account whose first value is unknown, or the range's own start.
 */
function checkpoints(points: readonly PortfolioHistoryPoint[]): Checkpoint[] {
  const indexOf = new Map(points.map(({ date }, index) => [date, index]));
  const linkOf = (index: number) => {
    const { added, addedSince } = points[index];
    const since = addedSince === null ? undefined : indexOf.get(addedSince);
    if (added === null || since === undefined || since >= index) return null;
    let started = 0n;
    for (const step of points.slice(since + 1, index + 1)) {
      if (step.started === null) return null;
      started += BigInt(step.started.minor);
    }
    return { since, added: BigInt(added.minor), started };
  };
  let index = points.length - 1;
  while (index > 0 && !linkOf(index)) index--;
  const found: Checkpoint[] = [];
  for (let link = linkOf(index); link; link = linkOf(index)) {
    found.push({ index, added: link.added, started: link.started });
    index = link.since;
  }
  if (found.length > 0) found.push({ index, added: 0n, started: 0n });
  return found.reverse();
}

/**
 * The line of each point, and of the money put in. Days between checkpoints
 * have no money put in of their own. A day with more holdings unvalued than
 * the fewest in the range is a gap: its sum leaves out what the others count.
 * Holdings with no value on every day are left out of every day alike.
 */
export function valuePoints(
  points: readonly PortfolioHistoryPoint[],
): ValuePoint[] {
  const fewest = Math.min(...points.map(({ unknownValues }) => unknownValues));
  const line: ValuePoint[] = points.map(({ date, value, unknownValues }) => {
    const isPartial = unknownValues > fewest;
    return {
      date,
      value: value === null || isPartial ? null : BigInt(value.minor),
      putIn: null,
      isPartial,
    };
  });
  const found = checkpoints(points);
  let putIn = line[found.at(0)?.index ?? 0]?.value ?? null;
  if (putIn === null) return line;
  for (const { index, added, started } of found) {
    putIn += added + started;
    line[index].putIn = putIn;
  }
  return line;
}

/**
 * How much of the change was put in, and how much is the market's, between
 * the first and the last checkpoint. With none, or with a holding that had a
 * value at only one of them, it is unknown.
 */
export function splitChange(
  points: readonly PortfolioHistoryPoint[],
): ValueSplit | null {
  if (points.length < 2) return null;
  const found = checkpoints(points);
  const first = points[found.at(0)?.index ?? 0];
  // Nothing known at all still says over which days.
  const last = points[found.at(-1)?.index ?? points.length - 1];
  const result = { from: first.date, to: last.date };
  if (
    found.length === 0 ||
    first.value === null ||
    last.value === null ||
    first.unknownValues !== last.unknownValues
  ) {
    return { ...result, parts: null };
  }
  const added = found.reduce((sum, step) => sum + step.added, 0n);
  const started = found.reduce((sum, step) => sum + step.started, 0n);
  const change = BigInt(last.value.minor) - BigInt(first.value.minor);
  return {
    ...result,
    parts: { market: change - added - started, added, started },
  };
}
