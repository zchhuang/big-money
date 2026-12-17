import { isSimilar } from './longBills';
import type { HistoryTransaction, OneOff } from './models';

/** Fewer months cannot show what is usual, so nothing is out of line. */
export const MONTHS_TO_COMPARE = 3;
/** A month is out of line this far above the others' middle one. */
const FAR_ABOVE = 1.6;
/** One purchase has to explain at least this much of what is too much. */
const EXPLAINS = 0.3;

export function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * The purchases that put a month of one category out of line, the largest of
 * each month first. Only single large ones: many small ones are spending, and
 * what most months have too, such as a rent nobody scheduled, is usual.
 */
export function findOneOffs(
  months: readonly {
    month: string;
    spent: number;
    transactions: readonly HistoryTransaction[];
  }[],
  /** Less than this matters to no budget. */
  smallest: number,
): OneOff[] {
  if (months.length < MONTHS_TO_COMPARE) return [];
  return months.flatMap(({ month, spent, transactions }) => {
    const others = months.filter(m => m.month !== month);
    const middle = Math.max(0, median(others.map(m => m.spent)));
    const limit = Math.max(middle * FAR_ABOVE, middle + smallest);
    const isRegular = ({ payee, amount }: HistoryTransaction) =>
      others.filter(other =>
        other.transactions.some(
          entry => entry.payee === payee && isSimilar(entry.amount, amount),
        ),
      ).length *
        2 >=
      others.length;
    const found: OneOff[] = [];
    let rest = spent;
    const largest = transactions
      .filter(
        entry =>
          entry.amount < 0 && entry.schedule == null && !isRegular(entry),
      )
      .sort((a, b) => a.amount - b.amount);
    for (const { id, date, payeeName, amount } of largest) {
      const size = 0 - amount;
      if (
        rest <= limit ||
        size < Math.max(smallest, (rest - middle) * EXPLAINS)
      ) {
        break;
      }
      found.push({
        id,
        date,
        month,
        payeeName,
        amount: size,
        isCounted: false,
      });
      rest -= size;
    }
    return found;
  });
}
