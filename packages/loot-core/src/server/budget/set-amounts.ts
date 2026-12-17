import * as db from '#server/db';
import { batchMessages } from '#server/sync';
import type { CategoryEntity } from '#types/models';

import { getBudget, setBudget } from './actions';

export type AmountToSet = {
  category: CategoryEntity['id'];
  amount: number;
  /** What it had when the person looked. */
  was: number;
};

/**
 * Budgets the amounts a person looked over, as one change. If any category was
 * deleted, or has another amount than they saw, nothing is written: what was
 * budgeted since, here or on another device, is not theirs to lose unseen.
 */
export async function setAmounts({
  month,
  amounts,
}: {
  month: string;
  amounts: readonly AmountToSet[];
}): Promise<{ error: 'changed' } | null> {
  const known = new Set(
    (
      await db.all<Pick<db.DbCategory, 'id'>>(
        'SELECT id FROM categories WHERE tombstone = 0',
      )
    ).map(({ id }) => id),
  );
  const isAsSeen = amounts.every(
    ({ category, was }) =>
      known.has(category) && getBudget({ category, month }) === was,
  );
  if (!isAsSeen) return { error: 'changed' };

  await batchMessages(async () => {
    for (const { category, amount } of amounts) {
      void setBudget({ category, month, amount });
    }
  });
  return null;
}
