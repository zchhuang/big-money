import {
  addDays,
  differenceInCalendarDays,
  getDate,
  subMonths,
} from 'date-fns';

import { RSchedule } from '#server/util/rschedule';
import { dayFromDate, parseDate } from '#shared/months';
import { getApproxNumberThreshold } from '#shared/rules';
import { recurConfigToRSchedule } from '#shared/schedules';
import type { DiscoverScheduleEntity, RecurConfig } from '#types/models';

export type DiscoveryTransaction = {
  id: string;
  date: string;
  account: string;
  payee: string | null;
  amount: number;
};
type Occurrence = { date: string; transactions: DiscoveryTransaction[] };
export type DiscoveryCandidate = {
  rank: number;
  amount: number;
  account: string;
  payee: string;
  date: RecurConfig;
  exactDate: boolean;
  exactAmount: boolean;
  evidence: NonNullable<DiscoverScheduleEntity['evidence']>;
};

/** The days a scheduled date accepts: two either side, oldest first. */
export function daysAround(date: string): string[] {
  const center = parseDate(date);
  return [-2, -1, 0, 1, 2].map(offset => dayFromDate(addDays(center, offset)));
}

// Match identity and amount together: another merchant charging the same amount
// must neither hide a match nor become evidence for this recurring series.
export function matchScheduleOccurrences(
  occurrences: Occurrence[],
  config: RecurConfig,
): DiscoveryCandidate[] {
  const ordered = [...occurrences].reverse();
  const [base, ...rest] = ordered;
  if (!base || !rest.length) return [];
  const candidates: DiscoveryCandidate[] = [];
  for (const transaction of base.transactions) {
    if (!transaction.payee || transaction.amount === 0) continue;
    const threshold = getApproxNumberThreshold(transaction.amount);
    const used = new Set([transaction.id]);
    const matches = [transaction];
    let rank =
      1 /
      (Math.abs(
        differenceInCalendarDays(
          parseDate(base.date),
          parseDate(transaction.date),
        ),
      ) +
        1);
    for (const occurrence of rest) {
      const match = occurrence.transactions.find(
        other =>
          other.payee === transaction.payee &&
          other.account === transaction.account &&
          !used.has(other.id) &&
          Math.sign(other.amount) === Math.sign(transaction.amount) &&
          Math.abs(other.amount - transaction.amount) <= threshold,
      );
      if (!match) break;
      used.add(match.id);
      matches.push(match);
      rank +=
        1 /
        (Math.abs(
          differenceInCalendarDays(
            parseDate(occurrence.date),
            parseDate(match.date),
          ),
        ) +
          1);
    }
    if (matches.length !== ordered.length) continue;
    const dates = matches.map(t => t.date).sort();
    candidates.push({
      rank,
      amount: transaction.amount,
      account: transaction.account,
      payee: transaction.payee,
      date: config,
      exactDate: rank === ordered.length,
      exactAmount: matches.every(t => t.amount === transaction.amount),
      evidence: {
        transactionCount: matches.length,
        firstDate: dates[0],
        lastDate: dates[dates.length - 1],
        minAmount: Math.min(...matches.map(t => t.amount)),
        maxAmount: Math.max(...matches.map(t => t.amount)),
      },
    });
  }
  return candidates;
}

type LongCadence = {
  config: RecurConfig;
  dates: string[];
  /** The days around each date that count as that occurrence. */
  windows: string[][];
  evidenceDates: Set<string>;
};

export type LongCadences = Map<string, LongCadence>;

function longCadence(latestDate: string, months: 3 | 12): LongCadence {
  const latest = parseDate(latestDate);
  const count = months === 12 ? 2 : 3;
  const config: RecurConfig = {
    start: dayFromDate(subMonths(latest, months * (count - 1))),
    frequency: months === 12 ? 'yearly' : 'monthly',
    ...(months === 3 ? { interval: 3 } : {}),
    ...(months === 3 && getDate(latest) > 28
      ? { patterns: [{ type: 'day', value: -1 }] }
      : {}),
  };
  // Use the actual recurrence engine's dates, including month-end and leap
  // behavior. Evidence must match the rule we will later create.
  const dates = new RSchedule({ rrules: recurConfigToRSchedule(config) })
    .occurrences({ take: count })
    .toArray()
    .map(occurrence => dayFromDate(occurrence.date));
  const windows = dates.map(date => daysAround(date));
  return { config, dates, windows, evidenceDates: new Set(windows.flat()) };
}

// Anchor long periods to actual merchant activity, rather than scanning every
// calendar day across years. Two annual observations are useful review evidence;
// quarterly candidates require three distinct observations.
export function findLongPeriodSchedules(
  transactions: DiscoveryTransaction[],
  // Many transactions share a date, and expanding a recurrence is the costly
  // part of this scan. Pass one map for several accounts to expand each anchor
  // date once per cadence.
  cadences: LongCadences = new Map(),
): DiscoveryCandidate[] {
  const groups = new Map<string, DiscoveryTransaction[]>();
  for (const transaction of transactions) {
    if (!transaction.payee || transaction.amount === 0) continue;
    const key = JSON.stringify([
      transaction.account,
      transaction.payee,
      Math.sign(transaction.amount),
    ]);
    const group = groups.get(key) ?? [];
    group.push(transaction);
    groups.set(key, group);
  }
  const result: DiscoveryCandidate[] = [];
  for (const group of groups.values()) {
    // Yearly evidence needs two transactions; quarterly needs three.
    if (group.length < 2) continue;
    group.sort((a, b) => b.date.localeCompare(a.date));
    const byDate = new Map<string, DiscoveryTransaction[]>();
    for (const transaction of group) {
      const bucket = byDate.get(transaction.date) ?? [];
      bucket.push(transaction);
      byDate.set(transaction.date, bucket);
    }
    const visitedAnchors = new Set<string>();
    // A later one-off purchase must not hide an older recurring series.
    for (const latest of group) {
      const anchorKey = JSON.stringify([latest.date, latest.amount]);
      if (visitedAnchors.has(anchorKey)) continue;
      visitedAnchors.add(anchorKey);
      for (const months of [3, 12] as const) {
        const cadenceKey = `${latest.date}/${months}`;
        let cadence = cadences.get(cadenceKey);
        if (!cadence) {
          cadence = longCadence(latest.date, months);
          cadences.set(cadenceKey, cadence);
        }
        const { config, dates, windows, evidenceDates } = cadence;
        const occurrences = dates.map((date, index) => ({
          date,
          transactions: windows[index].flatMap(day => byDate.get(day) ?? []),
        }));
        // Match this anchor only: another amount in the same date window has
        // its own anchor and must use its own intervening-charge threshold.
        occurrences[occurrences.length - 1].transactions = occurrences[
          occurrences.length - 1
        ].transactions.filter(transaction => transaction.id === latest.id);
        const matches = matchScheduleOccurrences(occurrences, config);
        if (matches.length === 0) continue;
        // A long cadence cannot explain monthly/weekly matching charges between
        // its sample dates, even when both candidates would receive equal ranks.
        const threshold = getApproxNumberThreshold(latest.amount);
        const hasInterveningCharges = group.some(
          transaction =>
            transaction.date >= dates[0] &&
            transaction.date <= dates[dates.length - 1] &&
            !evidenceDates.has(transaction.date) &&
            Math.abs(transaction.amount - latest.amount) <= threshold,
        );
        if (!hasInterveningCharges) result.push(...matches);
      }
    }
  }
  return result;
}
