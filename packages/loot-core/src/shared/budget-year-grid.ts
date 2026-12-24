import type { MonthCells } from '#shared/budget-over-time';
import * as monthUtils from '#shared/months';
import type { LeftOutPayment } from '#shared/one-offs';
import { sumLeftOutByCategory } from '#shared/one-offs';
import { median } from '#shared/suggested-budget/oneOffs';
import type { CategoryEntity, CategoryGroupEntity } from '#types/models';

/** How many finished months say what is usual. */
export const USUAL_MONTHS = 12;
/** Fewer finished months than this say nothing about a category. */
const MONTHS_TO_JUDGE = 3;
/** The last three months against the three before: this much up is rising. */
const RISING_SHARE = 0.15;
/** A usual and an average month under this share of the budget: mostly unused. */
const UNUSED_SHARE = 0.6;
/** A month this many times a usual one is a large one. */
const LARGE_MONTH = 2;
/** Lumpy: at most this many large months... */
const MOST_LARGE_MONTHS = 3;
/** ...holding at least this share of what the months spent. */
const LARGE_SHARE = 0.5;

/** Integer amounts. Spending is positive; a net refund is negative. */
export type GridMonth = { month: string; spent: number; budgeted: number };

/**
 * - `over`: over its budget in at least half of the finished months.
 * - `rising`: the last three months are up on the three before.
 * - `unused`: a usual month spends well under the budget it has now, and so
 *   does the average one. A bill every third month leaves a usual month at
 *   nothing, but the year spends its budget.
 * - `lumpy`: most months are small and a few large ones hold most of it; a
 *   monthly budget suits it less than keeping those outside the month.
 */
export type GridFlag = 'over' | 'rising' | 'unused' | 'lumpy';

export type GridStats = {
  /** The middle of the finished months, or null with too few of them. */
  usual: number | null;
  /** How many of the finished months spent more than their budget. */
  overCount: number;
  /** How many finished months the figures come from. */
  counted: number;
  /** The last three months against the three before, in whole percent. */
  trend: number | null;
  /** What the last three finished months spent, on average. */
  lastThree: number | null;
  /** What the finished months spent, on average. */
  average: number | null;
};

export type GridCategory = {
  id: CategoryEntity['id'];
  name: string;
  /** One for each of the grid's months. */
  months: GridMonth[];
  /** Its budget in the month chosen. */
  budget: number;
  stats: GridStats;
  flags: GridFlag[];
};

export type GridGroup = {
  id: CategoryGroupEntity['id'];
  name: string;
  months: GridMonth[];
  categories: GridCategory[];
};

export type YearGrid = {
  /** The months before the one chosen, oldest first. */
  months: string[];
  groups: GridGroup[];
};

/**
 * The months to read for a grid of `shown` months before `selected`, with
 * enough finished ones behind them to say what is usual. The month chosen is
 * read too: its budget is what a category is judged against.
 */
export function yearGridMonths(
  selected: string,
  current: string,
  shown: number,
  bounds: { start: string; end: string },
): string[] {
  const judgedTo = selected < current ? selected : current;
  const fromShown = monthUtils.subMonths(selected, shown);
  const fromUsual = monthUtils.subMonths(judgedTo, USUAL_MONTHS);
  const start = fromShown < fromUsual ? fromShown : fromUsual;
  return monthUtils.rangeInclusive(
    start < bounds.start ? bounds.start : start,
    selected,
  );
}

function isEmpty({ cells }: MonthCells) {
  return ['total-spent', 'total-budgeted', 'total-income'].every(
    name => !cells[name],
  );
}

function average(values: readonly number[]) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function statsOf(finished: readonly GridMonth[]): GridStats {
  const counted = finished.length;
  if (counted < MONTHS_TO_JUDGE) {
    return {
      usual: null,
      overCount: 0,
      counted,
      trend: null,
      lastThree: null,
      average: null,
    };
  }
  const spent = finished.map(entry => entry.spent);
  const before = average(spent.slice(-6, -3));
  return {
    usual: Math.round(median(spent)),
    overCount: finished.filter(
      entry => entry.spent > 0 && entry.spent > entry.budgeted,
    ).length,
    counted,
    trend:
      counted >= 6 && before > 0
        ? Math.round(((average(spent.slice(-3)) - before) / before) * 100)
        : null,
    lastThree: Math.round(average(spent.slice(-3))),
    average: Math.round(average(spent)),
  };
}

function isLumpy(finished: readonly GridMonth[], usual: number) {
  const total = finished.reduce((sum, entry) => sum + entry.spent, 0);
  const isLarge = (entry: GridMonth) =>
    entry.spent > 0 && entry.spent > usual * LARGE_MONTH;
  const large = finished.filter(isLarge);
  // Large months up to the last are a change, not a lump, unless the last is
  // one more of the large months the year had before.
  const isChange =
    isLarge(finished[finished.length - 1]) &&
    (large.length === 1 || isLarge(finished[finished.length - 2]));
  return (
    !isChange &&
    large.length > 0 &&
    large.length <= MOST_LARGE_MONTHS &&
    finished.length >= 6 &&
    large.reduce((sum, entry) => sum + entry.spent, 0) >= total * LARGE_SHARE
  );
}

function flagsOf(
  stats: GridStats,
  finished: readonly GridMonth[],
  budget: number,
): GridFlag[] {
  const flags: GridFlag[] = [];
  if (stats.usual === null) return flags;
  // A few large months make the others look over, or rising, when they are
  // not: they are what to look at.
  if (isLumpy(finished, stats.usual)) return ['lumpy'];
  const isOver = stats.overCount * 2 >= stats.counted && stats.overCount > 0;
  if (isOver) flags.push('over');
  if (!isOver && stats.trend !== null && stats.trend >= RISING_SHARE * 100) {
    flags.push('rising');
  }
  const mostSpent = Math.max(stats.usual, stats.average ?? 0);
  if (budget > 0 && mostSpent < budget * UNUSED_SHARE) flags.push('unused');
  return flags;
}

/**
 * Each category month by month, before the month chosen, and how its finished
 * months compare with its budget. What is kept outside the month (L064) is
 * left out of the months, as on Over time; its groups get no flags.
 */
export function buildYearGrid({
  groups,
  sheets,
  selected,
  current,
  shown,
  payments,
  outsideGroups,
}: {
  groups: readonly CategoryGroupEntity[];
  /** As `yearGridMonths` asks, oldest first, the month chosen last. */
  sheets: readonly MonthCells[];
  selected: string;
  current: string;
  /** How many months before the one chosen the grid has room for. */
  shown: number;
  payments: readonly LeftOutPayment[];
  outsideGroups: ReadonlySet<CategoryGroupEntity['id']>;
}): YearGrid {
  // Before its first record the budget was not there: that is not zero.
  const first = sheets.findIndex(sheet => !isEmpty(sheet));
  const before = (first === -1 ? [] : sheets.slice(first)).filter(
    sheet => sheet.month < selected,
  );
  const now = sheets.find(sheet => sheet.month === selected)?.cells ?? {};
  const leftOut = new Map(
    before.map(({ month }) => [month, sumLeftOutByCategory(payments, month)]),
  );
  const shownMonths = before.slice(-shown).map(({ month }) => month);
  const judgedTo = selected < current ? selected : current;

  const category = (
    entry: CategoryEntity,
    isOutside: boolean,
  ): GridCategory => {
    const all = before.map(({ month, cells }) => ({
      month,
      // The sheet keeps money out as a negative figure, and so does a
      // payment left out of the month.
      spent:
        0 -
        (cells[`sum-amount-${entry.id}`] ?? 0) +
        (leftOut.get(month)?.get(entry.id) ?? 0),
      budgeted: cells[`budget-${entry.id}`] ?? 0,
    }));
    const judged = all
      .filter(({ month }) => month < judgedTo)
      .slice(-USUAL_MONTHS);
    // Before its first budget or spending the category was not in use: those
    // months say nothing about it.
    const firstUsed = judged.findIndex(
      entry => entry.budgeted !== 0 || entry.spent !== 0,
    );
    const finished = firstUsed === -1 ? [] : judged.slice(firstUsed);
    const stats = statsOf(finished);
    const budget = now[`budget-${entry.id}`] ?? 0;
    return {
      id: entry.id,
      name: entry.name,
      months: all.slice(-shown),
      budget,
      stats,
      flags: isOutside ? [] : flagsOf(stats, finished, budget),
    };
  };

  return {
    months: shownMonths,
    groups: groups
      .filter(group => !group.is_income && !group.hidden)
      .map(group => {
        const categories = (group.categories ?? [])
          .filter(entry => !entry.hidden)
          .map(entry => category(entry, outsideGroups.has(group.id)));
        return {
          id: group.id,
          name: group.name,
          months: shownMonths.map((month, index) => ({
            month,
            spent: categories.reduce(
              (total, entry) => total + entry.months[index].spent,
              0,
            ),
            budgeted: categories.reduce(
              (total, entry) => total + entry.months[index].budgeted,
              0,
            ),
          })),
          categories,
        };
      })
      .filter(group => group.categories.length > 0),
  };
}
