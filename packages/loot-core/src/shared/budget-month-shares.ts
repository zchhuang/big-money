import type { CategoryEntity } from '#types/models';

import type {
  BudgetOverTime,
  OverTimeCategory,
  OverTimeGroup,
  Spending,
} from './budget-over-time';

/** A bill still to pay. Signed cents; null when the amount is unknown. */
export type CategorizedBill = {
  categoryId: CategoryEntity['id'] | null;
  amount: number | null;
};

export type ShareCategory = OverTimeCategory & {
  /** Bills still to come. Positive, as spending is. */
  due: number;
};

export type ShareGroup = Omit<OverTimeGroup, 'categories'> &
  Spending & {
    /** Of all that was spent, from 0 to 1; null for a net refund. */
    share: number | null;
    due: number;
    left: number;
    overspentCount: number;
    categories: ShareCategory[];
  };

export type MonthShares = {
  /** The most spent first. */
  groups: ShareGroup[];
  /** What hidden groups add to the total, if anything. */
  hidden: Spending | null;
  total: Spending;
  /** Bills that are in none of the groups, as their category is unknown. */
  unplacedDue: number;
};

/** Where one month's money went, with the bills still to come in their place. */
export function buildMonthShares(
  budget: BudgetOverTime,
  month: string,
  bills: readonly CategorizedBill[],
): MonthShares {
  const dueIn = new Map<string | null, number>();
  for (const { categoryId, amount } of bills) {
    dueIn.set(categoryId, (dueIn.get(categoryId) ?? 0) - (amount ?? 0));
  }

  const read = budget.groups.map(group => {
    const now = group.months.find(entry => entry.month === month);
    const categories = group.categories.map(category => ({
      ...category,
      due: dueIn.get(category.id) ?? 0,
    }));
    return {
      ...group,
      categories,
      spent: now?.spent ?? 0,
      budgeted: now?.budgeted ?? 0,
      due: add(categories.map(({ due }) => due)),
      left: add(categories.map(({ left }) => left)) + (group.hidden?.left ?? 0),
      overspentCount: categories.filter(({ isOverspent }) => isOverspent)
        .length,
    };
  });

  const entry = budget.months.find(({ month: id }) => id === month);
  const total = { spent: entry?.spent ?? 0, budgeted: entry?.budgeted ?? 0 };
  const hidden = {
    spent: total.spent - add(read.map(({ spent }) => spent)),
    budgeted: total.budgeted - add(read.map(({ budgeted }) => budgeted)),
  };
  // A refund in one group does not make the others a larger part.
  const out = add([...read, hidden].map(({ spent }) => Math.max(0, spent)));

  return {
    groups: read
      .map(group => ({
        ...group,
        share: group.spent < 0 || out === 0 ? null : group.spent / out,
      }))
      .sort((a, b) => b.spent - a.spent || b.due - a.due),
    hidden: hidden.spent || hidden.budgeted ? hidden : null,
    total,
    unplacedDue: add([...dueIn.values()]) - add(read.map(({ due }) => due)),
  };
}

function add(values: readonly number[]) {
  return values.reduce((sum, value) => sum + value, 0);
}
