import * as monthUtils from '#shared/months';

import type { HistoryTransaction, LongBill } from './models';

const CADENCES = [2, 3, 4, 6, 12];
const DAYS_IN_MONTH = 30.44;
const DAYS_OFF = 10;
/** How much one bill may differ from the next. */
const SIMILAR = 0.25;

export function isSimilar(a: number, b: number) {
  return Math.abs(a - b) <= SIMILAR * Math.max(Math.abs(a), Math.abs(b));
}

/** Whether a transaction is one of the bill's payments. */
export function isPaymentOf(bill: LongBill, entry: HistoryTransaction) {
  if (entry.category !== bill.category) return false;
  return bill.scheduleId != null && entry.schedule === bill.scheduleId
    ? true
    : bill.payee != null &&
        entry.payee === bill.payee &&
        isSimilar(0 - entry.amount, bill.amount);
}

/**
 * Bills nobody scheduled that the history shows: a payee paid at least twice,
 * about the same each time, every two, three, four, six or twelve months.
 */
export function findLongBills(
  transactions: readonly HistoryTransaction[],
  /** Less than this is not worth spreading. */
  smallest: number,
): LongBill[] {
  const byPayee = new Map<string, HistoryTransaction[]>();
  for (const entry of transactions) {
    if (entry.payee == null || entry.category == null) continue;
    const key = `${entry.payee}/${entry.category}`;
    byPayee.set(key, [...(byPayee.get(key) ?? []), entry]);
  }
  return [...byPayee].flatMap(([key, entries]): LongBill[] => {
    const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
    const last = sorted[sorted.length - 1];
    if (
      sorted.length < 2 ||
      0 - last.amount < smallest ||
      sorted.some(
        ({ amount, schedule }) =>
          schedule != null || !isSimilar(amount, last.amount),
      )
    ) {
      return [];
    }
    const gaps = sorted
      .slice(1)
      .map((entry, index) =>
        monthUtils.differenceInCalendarDays(entry.date, sorted[index].date),
      );
    const everyMonths = CADENCES.find(months =>
      gaps.every(days => Math.abs(days - months * DAYS_IN_MONTH) <= DAYS_OFF),
    );
    return everyMonths == null
      ? []
      : [
          {
            key,
            name: last.payeeName,
            payee: last.payee,
            scheduleId: null,
            category: last.category!,
            amount: 0 - last.amount,
            everyMonths,
            nextDate: null,
          },
        ];
  });
}
