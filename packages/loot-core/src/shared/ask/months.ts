import { buildOverTime, toMonthCells } from '#shared/budget-over-time';
import type { BudgetType, Spending } from '#shared/budget-over-time';
import * as monthUtils from '#shared/months';

import type { AskBudget } from './budget';
import { askError } from './models';
import type { Answered } from './models';

const MAX_MONTHS = 24;

export async function readBudget(
  budget: AskBudget,
  month: string,
  months: number,
) {
  const { send, today } = budget;
  const bounds = await send('get-budget-bounds');
  if (month < bounds.start || month > bounds.end) {
    throw askError(
      `The budget has months from ${bounds.start} to ${bounds.end}, not ${month}.`,
    );
  }
  const first = monthUtils.subMonths(month, Math.min(months, MAX_MONTHS) - 1);
  const budgetType: BudgetType =
    (await budget.prefs()).budgetType === 'tracking' ? 'tracking' : 'envelope';
  const sheets = await Promise.all(
    monthUtils
      .rangeInclusive(first < bounds.start ? bounds.start : first, month)
      .map(async entry =>
        toMonthCells(
          entry,
          await (budgetType === 'tracking'
            ? send('tracking-budget-month', { month: entry })
            : send('envelope-budget-month', { month: entry })),
        ),
      ),
  );
  return {
    budgetType,
    budget: buildOverTime({
      budgetType,
      groups: await budget.categories(),
      sheets,
      selected: month,
      current: monthUtils.getMonth(today),
    }),
  };
}

/** The budget of one month: spent against budgeted, and what is over. */
export async function budgetMonth(
  budget: AskBudget,
  {
    month = monthUtils.getMonth(budget.today),
    months = 1,
    categories = false,
  }: { month?: string; months?: number; categories?: boolean } = {},
): Promise<Answered> {
  const { today } = budget;
  const { budgetType, budget: read } = await readBudget(budget, month, months);
  const { money } = await budget.currency();
  const spending = ({ spent, budgeted }: Spending) => ({
    spent: money(spent),
    budgeted: money(budgeted),
  });
  const leftOut = [
    'Counts accounts on budget only, and nothing that has no category.',
  ];
  const isCurrent = month === monthUtils.getMonth(today);
  if (isCurrent) leftOut.push('The month is not over.');
  const last = monthUtils.lastDayOfMonth(month);
  const now = read.months.find(entry => entry.month === month);
  return {
    period: {
      from: monthUtils.firstDayOfMonth(read.months.at(0)?.month ?? month),
      to: isCurrent ? today : last,
    },
    leftOut,
    data: {
      month,
      kind: budgetType,
      total: now ? spending(now) : null,
      income: money(read.income),
      [budgetType === 'envelope'
        ? 'leftToAssign'
        : read.isProjected
          ? 'expectedToSave'
          : 'saved']: money(read.available),
      overspent: await Promise.all(
        read.overspent.map(async ({ name, left }) => ({
          category: await budget.text(name),
          over: money(0 - left),
        })),
      ),
      groups: await Promise.all(
        read.groups.map(async group => ({
          name: await budget.text(group.name),
          ...spending(
            group.months.find(entry => entry.month === month) ?? {
              spent: 0,
              budgeted: 0,
            },
          ),
          ...(categories
            ? {
                categories: await Promise.all(
                  group.categories.map(async entry => ({
                    name: await budget.text(entry.name),
                    ...spending(entry),
                    left: money(entry.left),
                  })),
                ),
              }
            : {}),
        })),
      ),
      ...(read.months.length > 1
        ? {
            byMonth: read.months.map(entry => ({
              month: entry.month,
              ...spending(entry),
            })),
          }
        : {}),
    },
  };
}
