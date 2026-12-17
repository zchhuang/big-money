import * as monthUtils from '#shared/months';

import type { HistoryCoverage, HistoryTransaction } from './models';

/** How many of the last full months a usual one is worked out from. */
export const MOST_MONTHS = 6;
/** Below this share of the spending, an account says little about a month. */
const SMALL_SHARE = 0.05;

/** Money that left the budget: not moved between its own accounts. */
export function isOutflow(transaction: HistoryTransaction) {
  return (
    transaction.amount < 0 &&
    !transaction.isStartingBalance &&
    (transaction.category != null || transaction.transferId == null)
  );
}

/**
 * The months the history covers from their first day to their last. An account
 * that arrived later with money in it, or owed on it, was in use before: the
 * months until then lack its spending. One that started empty was new.
 */
export function getCoverage({
  transactions,
  olderAccounts,
  month,
  today,
}: {
  transactions: readonly HistoryTransaction[];
  /** Those with transactions from before the ones given. */
  olderAccounts: ReadonlySet<string>;
  month: string;
  today: string;
}): HistoryCoverage {
  const accounts = new Map<
    string,
    { start: string; startedWith: number; spent: number }
  >();
  for (const entry of transactions) {
    const known = accounts.get(entry.account) ?? {
      start: entry.date,
      startedWith: 0,
      spent: 0,
    };
    if (entry.date < known.start) known.start = entry.date;
    if (entry.isStartingBalance) known.startedWith += entry.amount;
    if (isOutflow(entry)) known.spent -= entry.amount;
    accounts.set(entry.account, known);
  }
  if (accounts.size === 0) {
    return { full: [], firstFull: null, partial: null };
  }

  const first = [...accounts].reduce((a, b) =>
    b[1].start < a[1].start ? b : a,
  );
  const spentSince = (start: string) =>
    transactions
      .filter(entry => entry.date >= start && isOutflow(entry))
      .reduce((total, entry) => total - entry.amount, 0);
  const begins = [
    ...(olderAccounts.size > 0 ? [] : [first]),
    ...[...accounts].filter(
      ([id, { start, startedWith, spent }]) =>
        !olderAccounts.has(id) &&
        start > first[1].start &&
        startedWith !== 0 &&
        spent >= SMALL_SHARE * spentSince(start),
    ),
  ].reduce<{ account: string; start: string } | null>(
    (last, [account, { start }]) =>
      last == null || start > last.start ? { account, start } : last,
    null,
  );

  const current = monthUtils.monthFromDate(today);
  const last = monthUtils.prevMonth(month < current ? month : current);
  const startMonth = monthUtils.monthFromDate(begins?.start ?? first[1].start);
  const isWhole =
    begins == null || begins.start === monthUtils.firstDayOfMonth(begins.start);
  const firstFull = isWhole ? startMonth : monthUtils.nextMonth(startMonth);
  const active = new Set(
    transactions.filter(isOutflow).map(({ date }) => date.slice(0, 7)),
  );
  return {
    // A month with nothing in it was not collected, or not lived from here.
    full: (firstFull <= last ? monthUtils.rangeInclusive(firstFull, last) : [])
      .filter(entry => active.has(entry))
      .slice(-MOST_MONTHS),
    firstFull,
    partial:
      begins == null || isWhole || startMonth > last
        ? null
        : { month: startMonth, ...begins },
  };
}
