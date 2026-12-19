import { isSimilar } from './longBills';
import type { HistoryTransaction, OneOff } from './models';

/** Fewer months cannot show what is usual, so nothing is out of line. */
export const MONTHS_TO_COMPARE = 3;
/** A month is out of line this far above the others' middle one. */
export const FAR_ABOVE = 1.6;
/** One purchase has to explain at least this much of what is too much. */
const EXPLAINS = 0.3;

export function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The value a share `q` of them is at or below, between the nearest two. */
export function percentile(values: readonly number[], q: number) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  const high = Math.min(low + 1, sorted.length - 1);
  return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
}

/**
 * What the other months of a category usually come to, and how far above it a
 * month has to be to be out of line.
 */
export function getLimit(others: readonly number[], smallest: number) {
  const middle = Math.max(0, others.length === 0 ? 0 : median(others));
  return { middle, limit: Math.max(middle * FAR_ABOVE, middle + smallest) };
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
    const { middle, limit } = getLimit(
      others.map(m => m.spent),
      smallest,
    );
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
