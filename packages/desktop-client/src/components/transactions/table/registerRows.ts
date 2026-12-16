import { isPreviewId } from '@actual-app/core/shared/transactions';
import type { TransactionEntity } from '@actual-app/core/types/models';

/**
 * A line of an account page's table. All lines are the same height, headings
 * included, so that a list of any length can be drawn from its scroll position.
 */
export type RegisterRow =
  | {
      kind: 'transaction';
      id: string;
      transaction: TransactionEntity;
      index: number;
    }
  | { kind: 'day'; id: string; date: string }
  | { kind: 'expected'; id: string }
  /** Room at the end, so that the selection bar never covers the last row. */
  | { kind: 'end'; id: string };

type RegisterRowsOptions = {
  transactions: readonly TransactionEntity[];
  /** A heading over each day; they need the days to be in order. */
  hasDayHeadings: boolean;
  hasExpected: boolean;
};

export function registerRows({
  transactions,
  hasDayHeadings,
  hasExpected,
}: RegisterRowsOptions): RegisterRow[] {
  const rows: RegisterRow[] = [];
  if (hasExpected) rows.push({ kind: 'expected', id: 'expected' });

  const days = new Set<string>();
  let lastDay: string | null = null;
  transactions.forEach((transaction, index) => {
    const { date } = transaction;
    if (
      hasDayHeadings &&
      !isPreviewId(transaction.id) &&
      !transaction.is_child &&
      date !== lastDay
    ) {
      // A day comes twice only for a moment, while an edit is being saved.
      const id = days.has(date) ? `day/${date}/${index}` : `day/${date}`;
      rows.push({ kind: 'day', id, date });
      days.add(date);
      lastDay = date;
    }
    rows.push({ kind: 'transaction', id: transaction.id, transaction, index });
  });

  if (rows.length > 0) rows.push({ kind: 'end', id: 'end' });
  return rows;
}

/** Rows for a table without headings. */
export function plainRows(
  transactions: readonly TransactionEntity[],
): RegisterRow[] {
  return transactions.map((transaction, index) => ({
    kind: 'transaction',
    id: transaction.id,
    transaction,
    index,
  }));
}
