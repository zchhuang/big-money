import { v4 as uuidv4 } from 'uuid';

import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { SORT_INCREMENT } from '#server/db/sort';
import { withMutatorContext } from '#server/mutators';
import { createSchedule } from '#server/schedules/app';
import { batchMessages } from '#server/sync';
import { ruleModel, updateRule } from '#server/transactions/transaction-rules';
import {
  OUTSIDE_MONTH_GROUPS_PREF,
  parseOutsideMonthGroups,
  parseSortedSpending,
  serializeOutsideMonthGroups,
  serializeSortedSpending,
  SORTED_SPENDING_PREF,
} from '#shared/outside-month';
import { q } from '#shared/query';
import type {
  SetupPlan,
  SetupResult,
  SpendingKind,
  YearlyCost,
} from '#shared/suggested-budget/models';
import type { RuleActionEntity, RuleConditionEntity } from '#types/models';

import { getBudget, setBudget } from './actions';

export const OUTSIDE_MONTH_GROUP_NAME = 'Outside the month';
export const ONE_OFF_CATEGORY_NAME = 'One-offs';
export const MOVED_CATEGORY_NAME = 'Moved to investments';

type Outside = {
  groupId: string | null;
  oneOffCategory: string | null;
  movedCategory: string | null;
};

type YearlyToMake = {
  cost: YearlyCost;
  name: string;
  account: string | null;
};

async function readPref(id: string): Promise<string | undefined> {
  const row = await db.first<Pick<db.DbPreference, 'value'>>(
    'SELECT value FROM preferences WHERE id = ?',
    [id],
  );
  return row?.value ?? undefined;
}

async function findCategoryIn(
  groupId: string,
  name: string,
): Promise<string | null> {
  const row = await db.first<Pick<db.DbCategory, 'id'>>(
    'SELECT id FROM categories WHERE cat_group = ? AND UPPER(name) = ? AND tombstone = 0 LIMIT 1',
    [groupId, name.toUpperCase()],
  );
  return row?.id ?? null;
}

/**
 * The group outside the month the pref names, or failing that one already
 * named so (it cannot be made twice), with what it has of its two categories.
 */
async function findOutside(groupIds: ReadonlySet<string>): Promise<Outside> {
  const groups = await db.all<Pick<db.DbCategoryGroup, 'id' | 'name'>>(
    'SELECT id, name FROM category_groups WHERE tombstone = 0 ORDER BY sort_order, id',
  );
  const group =
    groups.find(({ id }) => groupIds.has(id)) ??
    groups.find(
      ({ name }) =>
        name.toUpperCase() === OUTSIDE_MONTH_GROUP_NAME.toUpperCase(),
    );
  if (!group) {
    return { groupId: null, oneOffCategory: null, movedCategory: null };
  }
  return {
    groupId: group.id,
    oneOffCategory: await findCategoryIn(group.id, ONE_OFF_CATEGORY_NAME),
    movedCategory: await findCategoryIn(group.id, MOVED_CATEGORY_NAME),
  };
}

/** Payee and category of each schedule still running, as `payee|category`. */
async function existingScheduleKeys(): Promise<Set<string>> {
  const { data } = (await aqlQuery(
    q('schedules').filter({ completed: false }).select(['_payee', '_actions']),
  )) as {
    data: Array<{ _payee: string | null; _actions: RuleActionEntity[] | null }>;
  };
  return new Set(
    data.map(({ _payee, _actions }) => {
      const category = (_actions ?? []).find(
        a => a.op === 'set' && a.field === 'category',
      );
      const value =
        category && 'value' in category && typeof category.value === 'string'
          ? category.value
          : '';
      return `${_payee ?? ''}|${value}`;
    }),
  );
}

/**
 * Undo takes a new row away by marking it deleted, which the preferences
 * table cannot be. So a pref setup is about to write for the first time gets
 * its empty value first, off the undo stack: Undo then brings back "none".
 */
async function seedPref(id: string, empty: string): Promise<void> {
  if (await db.first('SELECT id FROM preferences WHERE id = ?', [id])) return;
  await withMutatorContext({ undoListening: false }, () =>
    db.update('preferences', { id, value: empty }),
  );
}

async function planYearly(
  yearly: readonly YearlyCost[],
): Promise<YearlyToMake[]> {
  const existing = await existingScheduleKeys();
  const names = new Set(
    (
      await db.all<{ name: string | null }>(
        'SELECT name FROM schedules WHERE tombstone = 0',
      )
    ).map(({ name }) => name),
  );
  const toMake: YearlyToMake[] = [];
  for (const cost of yearly) {
    const key = `${cost.payee ?? ''}|${cost.category}`;
    if (existing.has(key)) continue;
    existing.add(key);

    const label =
      (cost.payee &&
        (
          await db.first<{ name: string }>(
            'SELECT name FROM payees WHERE id = ? AND tombstone = 0',
            [cost.payee],
          )
        )?.name) ||
      (
        await db.first<{ name: string }>(
          'SELECT name FROM categories WHERE id = ?',
          [cost.category],
        )
      )?.name ||
      'Payment';
    let name = `${label} (yearly)`;
    for (let n = 2; names.has(name); n++) name = `${label} (yearly ${n})`;
    names.add(name);

    const seen = await db.first<{ account: string | null }>(
      'SELECT acct AS account FROM transactions WHERE id = ? AND tombstone = 0',
      [cost.transactionId],
    );
    toMake.push({ cost, name, account: seen?.account ?? null });
  }
  return toMake;
}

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

  const groupIds = parseOutsideMonthGroups(
    await readPref(OUTSIDE_MONTH_GROUPS_PREF),
  );
  const sorted = parseSortedSpending(await readPref(SORTED_SPENDING_PREF));
  const found = await findOutside(groupIds);
  const isNewGroup = found.groupId == null;
  const groupId = found.groupId ?? uuidv4();
  const oneOffCategory = found.oneOffCategory ?? uuidv4();
  const movedCategory = found.movedCategory ?? uuidv4();

  const moves = moveExisting
    ? await paymentsToMove(choices, { oneOffCategory, movedCategory })
    : [];
  const toMake = await planYearly(yearly);
  await seedPref(OUTSIDE_MONTH_GROUPS_PREF, serializeOutsideMonthGroups([]));
  await seedPref(SORTED_SPENDING_PREF, serializeSortedSpending({}));
  const made: Array<{ scheduleId: string; category: string }> = [];

  await batchMessages(async () => {
    if (isNewGroup) {
      await db.insertWithUUID('category_groups', {
        id: groupId,
        name: OUTSIDE_MONTH_GROUP_NAME,
        is_income: 0,
        hidden: 0,
        sort_order:
          ((
            await db.first<Pick<db.DbCategoryGroup, 'sort_order'>>(
              'SELECT sort_order FROM category_groups WHERE tombstone = 0 ORDER BY sort_order DESC, id DESC LIMIT 1',
            )
          )?.sort_order ?? 0) + SORT_INCREMENT,
      });
    }
    const missing = [
      [found.oneOffCategory, oneOffCategory, ONE_OFF_CATEGORY_NAME],
      [found.movedCategory, movedCategory, MOVED_CATEGORY_NAME],
    ] as const;
    const last = await db.first<Pick<db.DbCategory, 'sort_order'>>(
      'SELECT sort_order FROM categories WHERE cat_group = ? AND tombstone = 0 ORDER BY sort_order DESC, id DESC LIMIT 1',
      [groupId],
    );
    let sortOrder = last?.sort_order ?? 0;
    for (const [existing, id, name] of missing) {
      if (existing != null) continue;
      sortOrder += SORT_INCREMENT;
      await db.insertWithUUID('categories', {
        id,
        name,
        cat_group: groupId,
        is_income: 0,
        hidden: 0,
        sort_order: sortOrder,
      });
      await db.insert('category_mapping', { id, transferId: id });
    }

    await db.update('preferences', {
      id: OUTSIDE_MONTH_GROUPS_PREF,
      value: serializeOutsideMonthGroups([...groupIds, groupId]),
    });
    const merged = { ...sorted };
    for (const { transactionId, kind } of choices) merged[transactionId] = kind;
    await db.update('preferences', {
      id: SORTED_SPENDING_PREF,
      value: serializeSortedSpending(merged),
    });

    for (const { id, category } of moves) {
      await db.updateTransaction({ id, category });
    }

    for (const { cost, name, account } of toMake) {
      const conditions: RuleConditionEntity[] = [
        {
          op: 'is',
          field: 'date',
          value: {
            start: cost.nextDate,
            frequency: 'yearly',
            patterns: [],
            skipWeekend: false,
            weekendSolveMode: 'after',
          },
        },
        { op: 'isapprox', field: 'amount', value: -cost.amount },
      ];
      if (cost.payee) {
        conditions.push({ op: 'is', field: 'payee', value: cost.payee });
      }
      if (account) {
        conditions.push({ op: 'is', field: 'account', value: account });
      }
      const scheduleId = await createSchedule({
        schedule: { name, posts_transaction: false },
        conditions,
      });
      made.push({ scheduleId, category: cost.category });
    }

    for (const { category, amount } of amounts) {
      void setBudget({ category, month, amount });
    }
  });

  if (made.length > 0) {
    await batchMessages(async () => {
      for (const { scheduleId, category } of made) {
        const row = await db.first<{
          id: string;
          conditions: string;
          actions: string;
        }>(
          'SELECT r.id, r.conditions, r.actions FROM schedules s JOIN rules r ON r.id = s.rule WHERE s.id = ?',
          [scheduleId],
        );
        if (!row) continue;
        const { conditions, actions } = ruleModel.toJS(row) as {
          conditions: RuleConditionEntity[];
          actions: RuleActionEntity[];
        };
        await updateRule({
          id: row.id,
          conditions,
          actions: [
            ...actions,
            { op: 'set', field: 'category', value: category },
          ],
        });
      }
    });
  }

  return { error: null, groupId, oneOffCategory, movedCategory };
}
