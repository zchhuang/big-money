import * as db from '#server/db';
import { batchMessages } from '#server/sync';
import {
  setCategoryRule,
  undoCategoryRule,
} from '#server/transactions/transaction-rules';
import { categoryToSave } from '#shared/categorization/mapping';
import type { CategorizedTransaction } from '#shared/categorization/mapping';
import type { Decision, SavedRule } from '#shared/categorization/types';

/** A merchant whose next transactions get this category, by name. */
export type SavedCategory = { payee: string; category: string };

/** Enough to find the latest few among those applied unseen. */
const HISTORY = 100;

async function isLearningOn() {
  const row = await db.first<{ value: string }>(
    "SELECT value FROM preferences WHERE id = 'learn-categories'",
  );
  return row?.value !== 'false';
}

/**
 * Saves the category of each merchant this batch settled, as the same rule
 * that category learning makes (L043). Follows the same two switches: the
 * budget's, and the payee's own.
 */
export async function saveCategories(
  decisions: readonly Decision[],
  batch: string,
): Promise<{ rules: SavedRule[]; saved: SavedCategory[] }> {
  const rules: SavedRule[] = [];
  const saved: SavedCategory[] = [];
  const ids = decisions
    .filter(d => d.batch === batch && d.status === 'applied')
    .flatMap(d => (d.payee ? [d.payee] : []));
  if (ids.length === 0 || !(await isLearningOn())) return { rules, saved };

  const planned: { payee: db.DbPayee; category: string }[] = [];
  for (const id of new Set(ids)) {
    const payee = await db.first<db.DbPayee>(
      `SELECT * FROM payees
        WHERE id = ? AND tombstone = 0 AND transfer_acct IS NULL
          AND learn_categories = 1`,
      [id],
    );
    if (!payee) continue;
    const latest = await db.all<CategorizedTransaction>(
      `SELECT t.id, t.category FROM v_transactions_internal_alive t
        WHERE t.payee = ? AND t.category IS NOT NULL AND t.is_parent = 0
        ORDER BY t.date DESC, t.id LIMIT ${HISTORY}`,
      [id],
    );
    const category = categoryToSave(decisions, latest);
    if (category) planned.push({ payee, category });
  }

  await batchMessages(async () => {
    for (const { payee, category } of planned) {
      const changes = await setCategoryRule(payee.id, category);
      if (changes.length === 0) continue;
      rules.push(...changes.map(change => ({ batch, category, ...change })));
      const row = await db.first<{ name: string }>(
        'SELECT name FROM categories WHERE id = ?',
        [category],
      );
      saved.push({ payee: payee.name, category: row?.name ?? '' });
    }
  });
  return { rules, saved };
}

/** Takes back what a batch saved, except rules the person changed since. */
export async function forgetCategories(rules: readonly SavedRule[]) {
  await batchMessages(async () => {
    for (const { category, ...change } of rules) {
      await undoCategoryRule(change, category);
    }
  });
}
