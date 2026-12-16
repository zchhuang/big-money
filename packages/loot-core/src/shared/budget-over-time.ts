import * as monthUtils from '#shared/months';
import type { CategoryEntity, CategoryGroupEntity } from '#types/models';

export type BudgetType = 'envelope' | 'tracking';

/** One month of the budget sheet: each cell by its name. */
export type MonthCells = { month: string; cells: Record<string, number> };

/** The cells a budget month handler returns, by name without the sheet's. */
export function toMonthCells(
  month: string,
  cells: ReadonlyArray<{ name: string; value: unknown }>,
): MonthCells {
  return {
    month,
    cells: Object.fromEntries(
      cells.map(({ name, value }) => [
        name.slice(name.indexOf('!') + 1),
        Number(value) || 0,
      ]),
    ),
  };
}

/** Integer amounts. Spending is positive here; a net refund is negative. */
export type Spending = { spent: number; budgeted: number };

export type OverTimeCategory = Spending & {
  id: CategoryEntity['id'];
  name: string;
  left: number;
  /** What is overspent stays here next month, so it needs no cover. */
  rollsOver: boolean;
  isOverspent: boolean;
};

export type OverTimeGroup = {
  id: CategoryGroupEntity['id'];
  name: string;
  /** Its place in the series; the last is shared by the groups that fold. */
  colorIndex: number;
  months: Array<Spending & { month: string }>;
  categories: OverTimeCategory[];
  /** What hidden categories add to the group's figures, if anything. */
  hidden: (Spending & { left: number }) | null;
};

export type OverTimeMonth = Spending & {
  month: string;
  isSoFar: boolean;
  /** By group id, and `REST` for the groups that fold. */
  byGroup: Record<string, number>;
  /** What the rest is made of: spending, and net refunds below zero. */
  rest: { spent: number; back: number };
};

export type BudgetOverTime = {
  months: OverTimeMonth[];
  groups: OverTimeGroup[];
  /** The groups with a color of their own, in the budget's order. */
  named: OverTimeGroup[];
  /** Some spending or budget belongs to no named group. */
  hasRest: boolean;
  income: number;
  /** Envelope: left to assign. Tracking: what the month saves. */
  available: number;
  /** Tracking: the month is not over, so `available` is what it is to save. */
  isProjected: boolean;
  /** Envelope only, the most overspent first. */
  overspent: OverTimeCategory[];
};

export const REST = 'rest';
/** One color each; past this many groups the last color is for the rest. */
export const SERIES_COUNT = 6;
const MONTHS_SHOWN = 7;

/**
 * The months to show. They end this month, and hold still while the person
 * steps through them; a month outside them ends or starts its own window.
 */
export function monthWindow(
  selected: string,
  current: string,
  bounds: { start: string; end: string },
): string[] {
  const reach = (end: string) => monthUtils.subMonths(end, MONTHS_SHOWN - 1);
  const end =
    selected > current || selected < reach(current) ? selected : current;
  const start = reach(end);
  return monthUtils.rangeInclusive(
    start < bounds.start ? bounds.start : start,
    end,
  );
}

function sum(values: readonly number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function isEmpty({ cells }: MonthCells) {
  return ['total-spent', 'total-budgeted', 'total-income'].every(
    name => !cells[name],
  );
}

/**
 * The budget month by month. Totals are the sheet's own, so they agree with
 * the table; what the named groups do not explain is the rest.
 */
export function buildOverTime({
  budgetType,
  groups,
  sheets,
  selected,
  current,
}: {
  budgetType: BudgetType;
  groups: readonly CategoryGroupEntity[];
  sheets: readonly MonthCells[];
  selected: string;
  current: string;
}): BudgetOverTime {
  // Before its first record the budget was not there: that is not zero.
  const first = sheets.findIndex(
    sheet =>
      !isEmpty(sheet) || sheet.month === selected || sheet.month === current,
  );
  const shown = first === -1 ? [] : sheets.slice(first);
  const now = shown.find(({ month }) => month === selected)?.cells ?? {};

  const spending = (cells: MonthCells['cells'], suffix: string): Spending => ({
    // The sheet keeps money out as a negative figure.
    spent: 0 - (cells[`group-sum-amount-${suffix}`] ?? 0),
    budgeted: cells[`group-budget-${suffix}`] ?? 0,
  });
  const totals = shown.map(({ month, cells }) => ({
    month,
    spent: 0 - (cells['total-spent'] ?? 0),
    // An envelope budget takes its total from what is available.
    budgeted:
      budgetType === 'envelope'
        ? 0 - (cells['total-budgeted'] ?? 0)
        : (cells['total-budgeted'] ?? 0),
  }));

  const category = ({ id, name }: CategoryEntity): OverTimeCategory => {
    const left = now[`leftover-${id}`] ?? 0;
    const rollsOver = Boolean(now[`carryover-${id}`]);
    return {
      id,
      name,
      spent: 0 - (now[`sum-amount-${id}`] ?? 0),
      budgeted: now[`budget-${id}`] ?? 0,
      left,
      rollsOver,
      isOverspent: left < 0 && !rollsOver,
    };
  };

  const expenses = groups.filter(group => !group.is_income);
  const visible = expenses
    .filter(group => !group.hidden)
    .map(group => {
      const months = shown.map(({ month, cells }) => ({
        month,
        ...spending(cells, group.id),
      }));
      const categories = (group.categories ?? [])
        .filter(entry => !entry.hidden)
        .map(category);
      const total = spending(now, group.id);
      const hidden = {
        spent: total.spent - sum(categories.map(entry => entry.spent)),
        budgeted: total.budgeted - sum(categories.map(entry => entry.budgeted)),
        left:
          (now[`group-leftover-${group.id}`] ?? 0) -
          sum(categories.map(entry => entry.left)),
      };
      return {
        id: group.id,
        name: group.name,
        months,
        categories,
        hidden: hidden.spent || hidden.budgeted || hidden.left ? hidden : null,
      };
    })
    .filter(
      ({ categories, months }) =>
        categories.length > 0 ||
        months.some(({ spent, budgeted }) => spent !== 0 || budgeted !== 0),
    );

  // A tracking budget leaves hidden groups out of its totals.
  const hidden =
    budgetType === 'envelope' ? expenses.filter(group => group.hidden) : [];
  const explained = (count: number) =>
    hidden.every(({ id }) =>
      shown.every(({ cells }) => spending(cells, id).spent === 0),
    ) &&
    totals.every((total, index) =>
      (['spent', 'budgeted'] as const).every(
        key =>
          total[key] ===
          sum(visible.slice(0, count).map(group => group.months[index][key])),
      ),
    );
  // As the table does: until a month is over, what its budget is to save.
  const isProjected = budgetType === 'tracking' && selected >= current;
  const namedCount =
    visible.length <= SERIES_COUNT && explained(SERIES_COUNT)
      ? visible.length
      : Math.min(visible.length, SERIES_COUNT - 1);
  const colored = visible.map((group, index) => ({
    ...group,
    colorIndex: index < namedCount ? index : SERIES_COUNT - 1,
  }));
  const named = colored.slice(0, namedCount);

  // Each group for itself, or one group's refund would cancel what another
  // spent.
  const unnamed = [...visible.slice(namedCount), ...hidden];
  const months = totals.map((total, index) => {
    const byGroup = Object.fromEntries(
      named.map(group => [group.id, group.months[index].spent]),
    );
    const net = total.spent - sum(Object.values(byGroup));
    const parts = unnamed.map(
      ({ id }) => spending(shown[index].cells, id).spent,
    );
    // What no group explains still counts.
    parts.push(net - sum(parts));
    return {
      ...total,
      isSoFar: total.month === current,
      byGroup: { ...byGroup, [REST]: net },
      rest: {
        spent: sum(parts.filter(value => value > 0)),
        back: sum(parts.filter(value => value < 0)),
      },
    };
  });

  return {
    months,
    groups: colored,
    named,
    hasRest: visible.length > namedCount || !explained(namedCount),
    income: now['total-income'] ?? 0,
    available:
      now[
        budgetType === 'envelope'
          ? 'to-budget'
          : isProjected
            ? 'total-saved'
            : 'real-saved'
      ] ?? 0,
    isProjected,
    overspent:
      budgetType === 'tracking'
        ? []
        : expenses
            .flatMap(group => (group.categories ?? []).map(category))
            .filter(({ isOverspent }) => isOverspent)
            .sort((a, b) => a.left - b.left),
  };
}
