import { aqlQuery } from '#server/aql';
import * as db from '#server/db';
import { createSchedule } from '#server/schedules/app';
import { batchMessages } from '#server/sync';
import { ruleModel, updateRule } from '#server/transactions/transaction-rules';
import { q } from '#shared/query';
import type { YearlyCost } from '#shared/suggested-budget/models';
import type { RuleActionEntity, RuleConditionEntity } from '#types/models';

export type YearlyToMake = {
  cost: YearlyCost;
  name: string;
  account: string | null;
};

/** A yearly schedule just made, whose rule has no category yet. */
export type MadeSchedule = { scheduleId: string; category: string };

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
 * The yearly schedules to make: one per cost, unless one for that payee and
 * category already runs. Read it before the batch that makes them.
 */
export async function planYearly(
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

/** Makes the schedules, in the caller's batch. */
export async function makeYearly(
  toMake: readonly YearlyToMake[],
): Promise<MadeSchedule[]> {
  const made: MadeSchedule[] = [];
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
  return made;
}

/**
 * Sets each schedule's category on its rule. A batch's writes are only read
 * once it ends, so this comes after the one that made them.
 */
export async function categorizeYearly(
  made: readonly MadeSchedule[],
): Promise<void> {
  if (made.length === 0) return;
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
