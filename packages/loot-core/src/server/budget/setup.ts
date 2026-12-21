import * as db from '#server/db';
import { batchMessages } from '#server/sync';
import {
  parseSortedSpending,
  serializeSortedSpending,
  SORTED_SPENDING_PREF,
} from '#shared/outside-month';
import type {
  SetupPlan,
  SetupResult,
  SpendingKind,
} from '#shared/suggested-budget/models';

import { getBudget, setBudget } from './actions';
import {
  makeOutsideMonth,
  planOutsideMonth,
  readPref,
  seedPref,
} from './outside-month';
import { categorizeYearly, makeYearly, planYearly } from './yearly-schedules';
import type { MadeSchedule } from './yearly-schedules';

/** The past payments to move: leaves only, not split parents or deleted. */
async function paymentsToMove(
  choices: SetupPlan['choices'],
  outside: { oneOffCategory: string; movedCategory: string },
): Promise<Array<{ id: string; category: string }>> {
  const latest = new Map<string, SpendingKind>();
  for (const { transactionId, kind } of choices) {
    latest.set(transactionId, kind);
  }

  const moves: Array<{ id: string; category: string }> = [];
  for (const [id, kind] of latest) {
    const target =
      kind === 'oneOff'
        ? outside.oneOffCategory
        : kind === 'moved'
          ? outside.movedCategory
          : null;
    if (target == null) continue;
    const row = await db.first<{ category: string | null }>(
      'SELECT category FROM transactions WHERE id = ? AND isParent = 0 AND tombstone = 0',
      [id],
    );
    if (row && row.category !== target) moves.push({ id, category: target });
  }
  return moves;
}

/**
 * Budget setup as one change (L064). Checks everything against what the
 * person saw first: if any amount is not the one shown, or a category is gone,
 * nothing is written. Otherwise it makes the group outside the month and its
 * two categories if missing, records the group and the sorted payments in the
 * synced prefs, moves past one-offs and moved money only with `moveExisting`
 * (D7), makes a yearly schedule per yearly cost unless one for that payee and
 * category already runs, and budgets the month.
 *
 * Every read happens before the batch, since a batch's writes are only seen
 * once it ends. The yearly schedules' category is set on their rule just after
 * it; the handler is undoable, so one Undo takes both back.
 */
export async function setUpBudget(plan: SetupPlan): Promise<SetupResult> {
  const { month, amounts, choices, yearly, moveExisting } = plan;

  const known = new Set(
    (
      await db.all<Pick<db.DbCategory, 'id'>>(
        'SELECT id FROM categories WHERE tombstone = 0',
      )
    ).map(({ id }) => id),
  );
  const isAsSeen =
    amounts.every(
      ({ category, was }) =>
        known.has(category) && getBudget({ category, month }) === was,
    ) && yearly.every(({ category }) => known.has(category));
  if (!isAsSeen) return { error: 'changed' };

  const sorted = parseSortedSpending(await readPref(SORTED_SPENDING_PREF));
  const outside = await planOutsideMonth();
  const { groupId, oneOffCategory, movedCategory } = outside;

  const moves = moveExisting
    ? await paymentsToMove(choices, { oneOffCategory, movedCategory })
    : [];
  const toMake = await planYearly(yearly);
  await seedPref(SORTED_SPENDING_PREF, serializeSortedSpending({}));
  let made: MadeSchedule[] = [];

  await batchMessages(async () => {
    await makeOutsideMonth(outside);
    const merged = { ...sorted };
    for (const { transactionId, kind } of choices) merged[transactionId] = kind;
    await db.update('preferences', {
      id: SORTED_SPENDING_PREF,
      value: serializeSortedSpending(merged),
    });

    for (const { id, category } of moves) {
      await db.updateTransaction({ id, category });
    }

    made = await makeYearly(toMake);

    for (const { category, amount } of amounts) {
      void setBudget({ category, month, amount });
    }
  });
  await categorizeYearly(made);

  return { error: null, groupId, oneOffCategory, movedCategory };
}
