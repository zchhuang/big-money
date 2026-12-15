import type { RecentChange } from './queries';

/** A row of the ledger, where a split payment is a parent and its parts. */
export type ChangeRow = RecentChange & {
  isParent: boolean;
  parentId: string | null;
};

/**
 * One change a payment. A split one counts the parts given and no more: a
 * part that moved to another account of the budget changed nothing.
 */
export function addUpParts(rows: readonly ChangeRow[]): RecentChange[] {
  const parts = new Map<string, number>();
  for (const { parentId, amount } of rows) {
    if (parentId === null) continue;
    parts.set(parentId, (parts.get(parentId) ?? 0) + amount);
  }
  return rows
    .filter(({ parentId }) => parentId === null)
    .map(({ id, date, amount, payee, notes, account, start, isParent }) => ({
      id,
      date,
      amount: isParent ? (parts.get(id) ?? 0) : amount,
      payee,
      notes,
      account,
      start,
    }))
    .filter(({ amount }) => amount !== 0);
}
