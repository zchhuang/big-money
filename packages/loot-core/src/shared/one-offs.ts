import type { CategoryEntity, CategoryGroupEntity } from '#types/models';

import { REST } from './budget-over-time';
import type { BudgetOverTime } from './budget-over-time';
import * as monthUtils from './months';
import { isLeftOutOfMonth } from './outside-month';
import { q } from './query';
import type { SpendingKind } from './suggested-budget/models';

/**
 * What a month leaves out (L064): the groups kept outside it, and the payments
 * sorted as other than usual that stayed in their category.
 */
export type OutsideMonth = {
  groups: ReadonlySet<CategoryGroupEntity['id']>;
  /** Only those `isLeftOutOfMonth`. */
  payments: readonly LeftOutPayment[];
};

/** A sorted payment left in its category. Signed cents, as in the ledger. */
export type LeftOutPayment = {
  id: string;
  date: string;
  category: CategoryEntity['id'];
  amount: number;
};

/** Nothing outside the month: every reader is as it was before L064. */
export const NOTHING_OUTSIDE_MONTH: OutsideMonth = {
  groups: new Set(),
  payments: [],
};

/** The ids of the sorted payments a month leaves out. */
export function getLeftOutIds(
  sorted: Readonly<Record<string, SpendingKind>>,
): string[] {
  return Object.entries(sorted)
    .filter(([, kind]) => isLeftOutOfMonth(kind))
    .map(([id]) => id)
    .sort();
}

/** The sorted payments of `start` to `end`, as the budget counts them. */
export function getLeftOutPaymentsQuery(
  ids: readonly string[],
  start: string,
  end: string,
) {
  return q('transactions')
    .filter({
      $and: [{ date: { $gte: start } }, { date: { $lte: end } }],
      id: { $oneof: [...ids] },
      'account.offbudget': false,
      category: { $ne: null },
    })
    .select(['id', 'date', 'category', 'amount']);
}

/** The categories of the groups outside the month. */
export function getOutsideCategories(
  groups: readonly CategoryGroupEntity[],
  outside: ReadonlySet<CategoryGroupEntity['id']>,
): ReadonlySet<CategoryEntity['id']> {
  return new Set(
    groups
      .filter(({ id }) => outside.has(id))
      .flatMap(({ categories }) => categories ?? [])
      .map(({ id }) => id),
  );
}

/** What each category's sorted payments of `month` add up to. Signed. */
export function sumLeftOutByCategory(
  payments: readonly LeftOutPayment[],
  month: string,
): ReadonlyMap<CategoryEntity['id'], number> {
  const sums = new Map<CategoryEntity['id'], number>();
  for (const { date, category, amount } of payments) {
    if (date.startsWith(month)) {
      sums.set(category, (sums.get(category) ?? 0) + amount);
    }
  }
  return sums;
}

/** A payment of the tally, from the ledger. */
export type OneOffRow = {
  id: string;
  date: string;
  category: CategoryEntity['id'];
  amount: number;
  payee: string | null;
  notes: string | null;
  /** Set on a transfer: money that went to one of the person's own accounts. */
  transfer: string | null;
};

/** `spent`: gone for good. `moved`: to the person's own accounts (D2). */
export type OneOffKind = 'spent' | 'moved';

export type OneOffPayment = OneOffRow & {
  kind: OneOffKind;
  /** Kept in its own category, only sorted; false when in the group. */
  isSortedOnly: boolean;
};

export type OneOffCategory = {
  id: CategoryEntity['id'];
  name: string;
  groupName: string;
  /** Twelve months, January first. Positive, as spending is. */
  months: number[];
  total: number;
};

export type OneOffsTally = {
  year: string;
  /** Positive, as spending is; a refund takes from it. */
  total: number;
  spent: number;
  moved: number;
  /** Those of the groups first, in their order, then the sorted ones'. */
  categories: OneOffCategory[];
  /** The newest first. */
  payments: OneOffPayment[];
};

/**
 * What the tally reads for `year`: whatever is in the groups' categories and
 * the payments sorted as one-offs or moved money. Null when there is nothing
 * to read, so no query is made.
 */
export function getOneOffsQuery(
  year: string,
  categories: ReadonlySet<CategoryEntity['id']>,
  sorted: Readonly<Record<string, SpendingKind>>,
) {
  const ids = getTalliedIds(sorted);
  const either = [
    ...(categories.size > 0 ? [{ category: { $oneof: [...categories] } }] : []),
    ...(ids.length > 0 ? [{ id: { $oneof: ids } }] : []),
  ];
  if (either.length === 0) return null;
  return q('transactions')
    .filter({
      $and: [
        { date: { $gte: `${year}-01-01` } },
        { date: { $lte: `${year}-12-31` } },
      ],
      $or: either,
      'account.offbudget': false,
      category: { $ne: null },
    })
    .select([
      'id',
      'date',
      'category',
      'amount',
      { payee: 'payee.name' },
      'notes',
      { transfer: 'transfer_id' },
    ])
    .orderBy([{ date: 'desc' }, 'id']);
}

/** Sorted payments the tally counts: yearly ones belong to a schedule. */
function getTalliedIds(sorted: Readonly<Record<string, SpendingKind>>) {
  return Object.entries(sorted)
    .filter(([, kind]) => kind === 'oneOff' || kind === 'moved')
    .map(([id]) => id)
    .sort();
}

/**
 * One year of what is outside the month, by category and month. A payment is
 * moved money when it was sorted so, or when it is a transfer to one of the
 * person's own accounts; anything else in the group is spent.
 */
export function buildOneOffsTally({
  year,
  groups,
  outside,
  sorted,
  rows,
}: {
  year: string;
  groups: readonly CategoryGroupEntity[];
  outside: ReadonlySet<CategoryGroupEntity['id']>;
  sorted: Readonly<Record<string, SpendingKind>>;
  rows: readonly OneOffRow[];
}): OneOffsTally {
  const inGroups = getOutsideCategories(groups, outside);
  const tallied = new Set(getTalliedIds(sorted));
  const payments = rows
    .filter(
      ({ id, date, category }) =>
        date.startsWith(year) && (inGroups.has(category) || tallied.has(id)),
    )
    .map((row): OneOffPayment => ({
      ...row,
      kind: sorted[row.id] === 'moved' || row.transfer ? 'moved' : 'spent',
      isSortedOnly: !inGroups.has(row.category),
    }));

  const names = new Map(
    groups.flatMap(group =>
      (group.categories ?? []).map(
        category =>
          [category.id, { ...category, groupName: group.name }] as const,
      ),
    ),
  );
  const byCategory = new Map<CategoryEntity['id'], OneOffCategory>();
  // A group's categories show even with nothing in them yet.
  for (const id of inGroups) byCategory.set(id, emptyCategory(id, names));
  for (const { category, date, amount } of payments) {
    const entry = byCategory.get(category) ?? emptyCategory(category, names);
    byCategory.set(category, entry);
    entry.months[monthUtils.getMonthIndex(date)] -= amount;
    entry.total -= amount;
  }

  const sum = (kind?: OneOffKind) =>
    payments
      .filter(payment => kind == null || payment.kind === kind)
      .reduce((total, { amount }) => total - amount, 0);
  return {
    year,
    total: sum(),
    spent: sum('spent'),
    moved: sum('moved'),
    categories: [...byCategory.values()],
    payments,
  };
}

function emptyCategory(
  id: CategoryEntity['id'],
  names: ReadonlyMap<string, { name: string; groupName: string }>,
): OneOffCategory {
  const known = names.get(id);
  return {
    id,
    name: known?.name ?? '',
    groupName: known?.groupName ?? '',
    months: Array.from({ length: 12 }, () => 0),
    total: 0,
  };
}

/**
 * The budget's months without what is kept outside them (L064), for the
 * figures that are spending: the month's spent and budgeted, each group's part
 * of it, and which categories need covering. Groups outside the month leave
 * `named` too, so the chart has no bar for them; `groups` keeps them, for
 * "Where it went"'s own row. With nothing outside, the budget is as it was.
 */
export function leaveOutOfMonths(
  budget: BudgetOverTime,
  { groups: outside, payments }: OutsideMonth,
  /** Each category's group, hidden categories too. */
  groupOf: ReadonlyMap<CategoryEntity['id'], CategoryGroupEntity['id']>,
): BudgetOverTime {
  if (outside.size === 0 && payments.length === 0) return budget;
  const named = new Set(budget.named.map(({ id }) => id));
  const counted = new Set(budget.groups.map(({ id }) => id));
  const outsideGroups = budget.groups.filter(({ id }) => outside.has(id));

  const months = budget.months.map((entry, index) => {
    const byGroup = { ...entry.byGroup };
    let { spent: restSpent, back: restBack } = entry.rest;
    let spent = entry.spent;
    let budgeted = entry.budgeted;
    // What one group's part was takes it out of its bar, or of the rest.
    const takeOut = (groupId: string, amount: number) => {
      spent -= amount;
      if (named.has(groupId)) {
        byGroup[groupId] -= amount;
      } else {
        byGroup[REST] -= amount;
        if (amount >= 0) restSpent -= amount;
        else restBack -= amount;
      }
    };
    for (const group of outsideGroups) {
      const own = group.months[index];
      takeOut(group.id, own?.spent ?? 0);
      budgeted -= own?.budgeted ?? 0;
      delete byGroup[group.id];
    }
    for (const [category, amount] of sumLeftOutByCategory(
      payments,
      entry.month,
    )) {
      const groupId = groupOf.get(category);
      if (groupId != null && counted.has(groupId) && !outside.has(groupId)) {
        takeOut(groupId, 0 - amount);
      }
    }
    return {
      ...entry,
      spent,
      budgeted,
      byGroup,
      rest: { spent: restSpent, back: restBack },
    };
  });

  const outsideCategories = new Set(
    [...groupOf].flatMap(([category, groupId]) =>
      outside.has(groupId) ? [category] : [],
    ),
  );
  return {
    ...budget,
    months,
    named: budget.named.filter(({ id }) => !outside.has(id)),
    overspent: budget.overspent.filter(({ id }) => !outsideCategories.has(id)),
  };
}
