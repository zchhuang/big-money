import * as monthUtils from '#shared/months';
import type { CategoryEntity, CategoryGroupEntity } from '#types/models';

import { getCoverage, isOutflow } from './coverage';
import { findLongBills, isPaymentOf } from './longBills';
import type {
  CategorySuggestion,
  HistoryMonth,
  HistoryTransaction,
  LongBill,
  ScheduledPayment,
  SuggestedBudget,
} from './models';
import { findOneOffs, median, MONTHS_TO_COMPARE } from './oneOffs';

/** The owner's choice: a usual month, and this much more. */
const ROOM = 1.1;
/** Months this close to each other are the same, so they need no room. */
const STEADY = 0.05;
/** Of a month's spending; less than this is too small to single out. */
const SMALL_SHARE = 0.025;

/**
 * How far back to read: enough to see a yearly bill twice. The end is today:
 * what an account spends this month says whether it matters.
 */
export function getHistoryRange(today: string) {
  return {
    start: monthUtils.firstDayOfMonth(monthUtils.subMonths(today, 13)),
    end: today,
  };
}

export type SuggestBudgetInput = {
  groups: readonly CategoryGroupEntity[];
  /** The month to budget. */
  month: string;
  today: string;
  /** One unit of the currency, in the amounts' own. */
  unit: number;
  /** Of the budget's accounts, for the whole of `getHistoryRange`. */
  transactions: readonly HistoryTransaction[];
  /** Accounts with transactions from before that. */
  olderAccounts: ReadonlySet<string>;
  scheduled: readonly ScheduledPayment[];
  /** The scheduled ones; those only the history shows are found here. */
  bills: readonly LongBill[];
  /** What each category has in the month now. */
  budgeted: Readonly<Record<CategoryEntity['id'], number>>;
  /** What each brings along from the months before, for a bill to use. */
  saved: Readonly<Record<CategoryEntity['id'], number>>;
  /** One-offs the person wants counted. */
  countedOneOffs: ReadonlySet<string>;
};

const sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);

function roundUp(value: number, step: number) {
  return value <= 0 ? 0 : Math.ceil(value / step) * step;
}

function groupBy<T>(values: readonly T[], keyOf: (value: T) => string) {
  const groups = new Map<string, T[]>();
  for (const value of values) {
    const key = keyOf(value);
    const others = groups.get(key);
    if (others) others.push(value);
    else groups.set(key, [value]);
  }
  return groups;
}

/**
 * One amount per category from the person's own full months, with everything it
 * rests on. Nothing here writes: it is a proposal to look over.
 */
export function suggestBudget({
  groups,
  month,
  today,
  unit,
  transactions,
  olderAccounts,
  scheduled,
  bills: scheduledBills,
  budgeted,
  saved,
  countedOneOffs,
}: SuggestBudgetInput): SuggestedBudget {
  const coverage = getCoverage({ transactions, olderAccounts, month, today });
  const { full } = coverage;
  const expenses = groups
    .filter(group => !group.is_income && !group.hidden)
    .map(group => ({
      ...group,
      categories: (group.categories ?? []).filter(entry => !entry.hidden),
    }));
  const spendingIds = new Set(
    expenses.flatMap(group => group.categories.map(({ id }) => id)),
  );
  const incomeIds = new Set(
    groups
      .filter(group => group.is_income)
      .flatMap(group => (group.categories ?? []).map(({ id }) => id)),
  );

  const spending = transactions.filter(
    ({ category, isStartingBalance }) =>
      category != null && spendingIds.has(category) && !isStartingBalance,
  );
  const byMonth = groupBy(spending, ({ date }) => date.slice(0, 7));
  const spentIn = (entries: readonly HistoryTransaction[] = []) =>
    0 - sum(entries.map(({ amount }) => amount));
  const smallest = Math.max(
    unit,
    full.length === 0
      ? 0
      : SMALL_SHARE * median(full.map(entry => spentIn(byMonth.get(entry)))),
  );

  const bills = [
    ...scheduledBills,
    ...findLongBills(spending, smallest).filter(
      found =>
        !scheduledBills.some(
          known =>
            known.category === found.category && known.payee === found.payee,
        ),
    ),
  ];
  const billsOf = groupBy(bills, ({ category }) => category);
  const byCategory = groupBy(spending, ({ category }) => category!);
  const scheduledOf = groupBy(
    scheduled.filter(({ category }) => category != null),
    ({ category }) => category!,
  );

  const suggestedGroups = expenses
    .map(({ id, name, categories }) => ({
      id,
      name,
      categories: categories
        .map(category =>
          suggestCategory({
            category,
            full,
            unit,
            smallest,
            transactions: byCategory.get(category.id) ?? [],
            bills: billsOf.get(category.id) ?? [],
            scheduled: scheduledOf.get(category.id) ?? [],
            budgeted: budgeted[category.id] ?? 0,
            saved: Math.max(0, saved[category.id] ?? 0),
            countedOneOffs,
          }),
        )
        // Nothing to say about a category that was never used.
        .filter(
          entry =>
            entry.amount > 0 ||
            entry.budgeted !== 0 ||
            entry.months.some(({ spent }) => spent !== 0),
        ),
    }))
    .filter(({ categories }) => categories.length > 0);
  const all = suggestedGroups.flatMap(({ categories }) => categories);

  const toMonth = (
    entry: string,
    kind: HistoryMonth['kind'],
  ): HistoryMonth => ({
    month: entry,
    kind,
    spent: spentIn(byMonth.get(entry)),
    leftOut: sum(
      all.flatMap(({ months }) =>
        months.filter(m => m.month === entry).map(m => m.leftOut),
      ),
    ),
  });
  const current = monthUtils.monthFromDate(today);

  const inFull = (entry: HistoryTransaction) =>
    full.includes(entry.date.slice(0, 7));
  const without = transactions.filter(
    entry => entry.category == null && isOutflow(entry) && inFull(entry),
  );
  const income = sum(
    transactions
      .filter(
        entry =>
          entry.category != null &&
          incomeIds.has(entry.category) &&
          !entry.isStartingBalance &&
          inFull(entry),
      )
      .map(({ amount }) => amount),
  );
  const count = Math.max(1, full.length);

  return {
    month,
    coverage,
    months: [
      ...(coverage.partial ? [toMonth(coverage.partial.month, 'partial')] : []),
      ...full.map(entry => toMonth(entry, 'full')),
      ...(month >= current ? [toMonth(current, 'soFar')] : []),
    ],
    groups: suggestedGroups,
    usualMonth:
      full.length === 0
        ? null
        : sum(
            all.map(
              ({ usual, bills: spread }) =>
                (usual?.average ?? 0) + sum(spread.map(getMonthlyShare)),
            ),
          ),
    usualIncome: income > 0 ? Math.round(income / count) : null,
    uncategorized: {
      count: without.length,
      perMonth: Math.round(spentIn(without) / count),
    },
    unplaced: scheduled.filter(
      ({ category }) => category == null || !spendingIds.has(category),
    ),
  };
}

/** What a bill takes of every month. */
export function getMonthlyShare({ amount, everyMonths }: LongBill) {
  return Math.round(amount / everyMonths);
}

/** How much a category's full months differ, for the size it usually has. */
export function getSteadiness({
  usual,
}: Pick<CategorySuggestion, 'usual'>): 'steady' | 'varies' | 'comesAndGoes' {
  if (usual == null || usual.average <= 0) return 'comesAndGoes';
  const spread = (usual.high - usual.low) / usual.average;
  return spread < 0.35 ? 'steady' : spread < 0.9 ? 'varies' : 'comesAndGoes';
}

function suggestCategory({
  category: { id, name },
  full,
  unit,
  smallest,
  transactions,
  bills,
  scheduled,
  budgeted,
  saved,
  countedOneOffs,
}: {
  category: CategoryEntity;
  full: readonly string[];
  unit: number;
  smallest: number;
  transactions: readonly HistoryTransaction[];
  bills: LongBill[];
  scheduled: ScheduledPayment[];
  budgeted: number;
  saved: number;
  countedOneOffs: ReadonlySet<string>;
}): CategorySuggestion {
  const months = full.map(month => {
    const ofMonth = transactions.filter(({ date }) => date.startsWith(month));
    const regular = ofMonth.filter(
      entry => !bills.some(bill => isPaymentOf(bill, entry)),
    );
    return {
      month,
      all: 0 - sum(ofMonth.map(({ amount }) => amount)),
      spent: 0 - sum(regular.map(({ amount }) => amount)),
      transactions: regular,
    };
  });
  const oneOffs = findOneOffs(months, smallest).map(entry => ({
    ...entry,
    isCounted: countedOneOffs.has(entry.id),
  }));
  const kept = months.map(
    ({ month, spent }) =>
      spent -
      sum(
        oneOffs
          .filter(entry => entry.month === month && !entry.isCounted)
          .map(({ amount }) => amount),
      ),
  );
  const usual =
    kept.length === 0
      ? null
      : {
          average: Math.round(sum(kept) / kept.length),
          low: Math.min(...kept),
          high: Math.max(...kept),
        };

  // A bill due this month needs all of itself, less what was saved up for it.
  const isLong = ({ scheduleId }: ScheduledPayment) =>
    bills.some(bill => bill.scheduleId === scheduleId);
  const due = (isOfBill: boolean) =>
    sum(
      scheduled
        .filter(payment => isLong(payment) === isOfBill)
        .map(({ amount }) => amount),
    );
  const billDue = Math.max(0, due(true) - saved);
  const regularDue = due(false);
  const average = usual?.average ?? 0;
  const isSteady =
    usual != null &&
    kept.length > 1 &&
    average > 0 &&
    usual.high - usual.low <= STEADY * average;
  // What is due covers the usual month, so there is nothing to leave room for.
  const isAsScheduled = regularDue > 0 && average <= regularDue * (1 + STEADY);
  const regular = isSteady
    ? roundUp(kept[kept.length - 1], unit)
    : isAsScheduled
      ? 0
      : roundUp(
          // A month or two show what was spent, which is offered as it is.
          Math.round(average * (full.length < MONTHS_TO_COMPARE ? 1 : ROOM)),
          5 * unit,
        );
  const spread = sum(bills.map(bill => roundUp(getMonthlyShare(bill), unit)));
  const fromRegular = Math.max(regular, roundUp(regularDue, unit));
  const fromBills = Math.max(spread, roundUp(billDue, unit));
  const amount = fromRegular + fromBills;

  const basis =
    amount === 0
      ? 'nothing'
      : fromRegular > regular || fromBills > spread
        ? 'scheduled'
        : regular === 0
          ? 'bill'
          : isSteady
            ? 'steady'
            : 'usual';
  return {
    id,
    name,
    amount,
    basis,
    usual,
    months: months.map(({ month, all }, index) => ({
      month,
      spent: all,
      leftOut: all - kept[index],
    })),
    oneOffs,
    bills,
    scheduled,
    budgeted,
    isReady:
      budgeted === 0 &&
      amount > 0 &&
      // Nor do they show what is usual.
      (full.length >= MONTHS_TO_COMPARE ||
        basis === 'scheduled' ||
        basis === 'bill'),
  };
}
