import type { PortfolioHistoryPoint } from '@actual-app/core/types/models';

import { rangeStart } from '#components/wealth/wealthModel';

// The value over time, and what made it change (W5.1). Pure.

export const PORTFOLIO_RANGES = ['1M', '3M', '1Y', 'All'] as const;
export type PortfolioRange = (typeof PORTFOLIO_RANGES)[number];

export type ValuePoint = {
  date: string;
  value: bigint | null;
  /** The first value plus the money put in since; null once unknown. */
  putIn: bigint | null;
};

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
 * The points of the range, which ends on the last day read. The first is the
 * value held when it began.
 */
export function pointsInRange(
  points: readonly PortfolioHistoryPoint[],
  range: PortfolioRange,
): PortfolioHistoryPoint[] {
  const first = points.at(0);
  const last = points.at(-1);
  if (!first || !last) return [];
  const start = rangeStart(range, last.date, first.date);
  const after = points.findIndex(({ date }) => date > start);
  if (after === -1) return [last];
  return [
    { ...points[Math.max(after - 1, 0)], date: start },
    ...points.slice(after),
  ];
}

/** The line of each point, and of the money put in. */
export function valuePoints(
  points: readonly PortfolioHistoryPoint[],
): ValuePoint[] {
  let putIn: bigint | null = null;
  return points.map(({ date, value, added, started }, index) => {
    const now = value === null ? null : BigInt(value.minor);
    if (index === 0) {
      putIn = now;
    } else if (putIn !== null) {
      putIn =
        added === null || started === null
          ? null
          : putIn + BigInt(added.minor) + BigInt(started.minor);
    }
    return { date, value: now, putIn };
  });
}

/**
 * How much of the change was put in, and how much is the market's. Activity
 * can be read later than the holdings, so the split ends on the last day it
 * is known for. A gap before that, an account whose first value is unknown, or a holding that had a value at only one
 * end, leaves it unknown.
 */
export function splitChange(
  points: readonly PortfolioHistoryPoint[],
): ValueSplit | null {
  const first = points.at(0);
  if (!first || points.length < 2) return null;
  const steps = points.slice(1);
  let known = steps.length - 1;
  const isKnown = ({ added, started }: PortfolioHistoryPoint) =>
    added !== null && started !== null;
  while (known >= 0 && !isKnown(steps[known])) known--;
  // Nothing known at all still says over which days.
  const last = known === -1 ? steps[steps.length - 1] : steps[known];
  const covered = steps.slice(0, known + 1);
  const result = { from: first.date, to: last.date };
  if (
    known === -1 ||
    first.value === null ||
    last.value === null ||
    first.unknownValues !== last.unknownValues
  ) {
    return { ...result, parts: null };
  }
  let added = 0n;
  let started = 0n;
  for (const step of covered) {
    if (step.added === null || step.started === null) {
      return { ...result, parts: null };
    }
    added += BigInt(step.added.minor);
    started += BigInt(step.started.minor);
  }
  const change = BigInt(last.value.minor) - BigInt(first.value.minor);
  return {
    ...result,
    parts: { market: change - added - started, added, started },
  };
}
