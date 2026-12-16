import type { TransactionEntity } from '@actual-app/core/types/models';

/**
 * One row to a transaction. A split is one row, unless the filters match only
 * some of its parts: then those are.
 */
export function phoneRows(
  transactions: readonly TransactionEntity[],
): TransactionEntity[] {
  return transactions.flatMap(transaction => {
    if (transaction.is_child) return [];
    const parts = transaction.subtransactions ?? [];
    const matching = parts.filter(part => !part._unmatched);
    const isWhole = !transaction._unmatched || matching.length === parts.length;
    return isWhole ? [transaction] : matching;
  });
}
