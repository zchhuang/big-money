import * as monthUtils from '#shared/months';
import type { CategoryEntity, CategoryGroupEntity } from '#types/models';

import { seasonalMonthId } from './classify';
import {
  getCoverage,
  getSpendingGroups,
  HISTORY_MONTHS,
  isOutflow,
  MOST_MONTHS,
} from './coverage';
import { findLongBills, isPaymentOf } from './longBills';
import type {
  CategorySuggestion,
  HistoryMonth,
  HistoryTransaction,
  LongBill,
  OneOff,
  ScheduledPayment,
  SpendingKind,
  SuggestedBudget,
} from './models';
import {
  findOneOffs,
  getLimit,
  median,
  MONTHS_TO_COMPARE,
  percentile,
} from './oneOffs';

/** The owner's choice: a usual month, and this much more (L057, D5). */
export const ROOM = 1.1;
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
  /**
   * How many of the last full months a usual one comes from: 3, 6 or 12 (D4).
   * `MOST_MONTHS` unless chosen.
   */
  window?: number;
  /** How many full months to show, never fewer than the window. */
  lookBack?: number;
  /**
   * Payments sorted in setup, by transaction id (L064). What is not `usual` is
   * left out of the month; `yearly` is spread over twelve months even when it
   * was seen once. A month that stood out is sorted by `seasonalMonthId`.
   */
  sorted?: Readonly<Record<string, SpendingKind>>;
  /** Category groups kept outside the month: they get no suggestion. */
  outsideGroups?: ReadonlySet<string>;
};

/** How a transaction is taken, from what the person sorted and counted. */
type Treatment = {
  /** Out of the month: a one-off, money moved, or a transfer off budget. */
  isLeftOut: (entry: HistoryTransaction) => boolean;
  isYearly: (entry: HistoryTransaction) => boolean;
  isCounted: (id: string) => boolean;
  kindOf: (id: string) => SpendingKind | undefined;
};

function getTreatment(
  sorted: Readonly<Record<string, SpendingKind>>,
  countedOneOffs: ReadonlySet<string>,
): Treatment {
  const kindOf = (id: string) =>
    Object.hasOwn(sorted, id) ? sorted[id] : undefined;
  return {
    kindOf,
    isLeftOut: ({ id, isToOffBudget }) => {
      const kind = kindOf(id);
      // Money moved is never spending (D2), unless the person says it is.
      return kind == null
        ? isToOffBudget === true && !countedOneOffs.has(id)
        : kind === 'oneOff' || kind === 'moved';
    },
    isYearly: ({ id }) => kindOf(id) === 'yearly',
    isCounted: id => kindOf(id) === 'usual' || countedOneOffs.has(id),
  };
}

/** Sorted as yearly: the last payment of each payee is spread like a bill. */
function getSortedBills(
  spending: readonly HistoryTransaction[],
  { isYearly }: Treatment,
): LongBill[] {
  const latest = new Map<string, HistoryTransaction>();
  for (const entry of spending) {
    if (!isYearly(entry) || entry.amount >= 0) continue;
    const key = `${entry.category}/${entry.payee ?? entry.id}`;
    const known = latest.get(key);
    if (known == null || entry.date > known.date) latest.set(key, entry);
  }
  return [...latest.values()].map(entry => ({
    key: `sorted/${entry.id}`,
    name: entry.payeeName,
    payee: entry.payee,
    scheduleId: null,
    category: entry.category!,
    amount: 0 - entry.amount,
    everyMonths: 12,
    nextDate: null,
  }));
}

const isSameBill = (a: LongBill, b: LongBill) =>
  a.category === b.category && a.payee != null && a.payee === b.payee;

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
  window = MOST_MONTHS,
  lookBack,
  sorted = {},
  outsideGroups = new Set(),
}: SuggestBudgetInput): SuggestedBudget {
  const read = getCoverage({ transactions, olderAccounts, month, today });
  const size = Math.min(HISTORY_MONTHS, Math.max(1, Math.round(window)));
  // The usual month rests on the window; more months can be shown beside it.
  const full = read.full.slice(-size);
  const listed = read.full.slice(-Math.max(size, lookBack ?? size));
  const coverage = { ...read, full };
  const treatment = getTreatment(sorted, countedOneOffs);
  const expenses = getSpendingGroups(groups, outsideGroups);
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
  // What the person sorted out of the month says nothing of a usual one.
  const ordinary = spending.filter(
    entry => !treatment.isLeftOut(entry) && !treatment.isYearly(entry),
  );
  const ordinaryByMonth = groupBy(ordinary, ({ date }) => date.slice(0, 7));
  const smallest = Math.max(
    unit,
    full.length === 0
      ? 0
      : SMALL_SHARE *
          median(full.map(entry => spentIn(ordinaryByMonth.get(entry)))),
  );

  const sortedBills = getSortedBills(spending, treatment).filter(
    entry => !scheduledBills.some(known => isSameBill(known, entry)),
  );
  const known = [...scheduledBills, ...sortedBills];
  const bills = [
    ...known,
    ...findLongBills(ordinary, smallest).filter(
      found =>
        !known.some(
          entry =>
            entry.category === found.category && entry.payee === found.payee,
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
            listed,
            size: full.length,
            unit,
            smallest,
            transactions: byCategory.get(category.id) ?? [],
            bills: billsOf.get(category.id) ?? [],
            scheduled: scheduledOf.get(category.id) ?? [],
            budgeted: budgeted[category.id] ?? 0,
            saved: Math.max(0, saved[category.id] ?? 0),
            treatment,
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
      // Only when the months shown go back to where the history starts.
      ...(coverage.partial && listed.length === read.full.length
        ? [toMonth(coverage.partial.month, 'partial')]
        : []),
      ...listed.map(entry => toMonth(entry, 'full')),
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
  listed,
  size,
  unit,
  smallest,
  transactions,
  bills: known,
  scheduled,
  budgeted,
  saved,
  treatment: { isLeftOut, isYearly, isCounted, kindOf },
}: {
  category: CategoryEntity;
  /** The full months shown; the last `size` of them are the window. */
  listed: readonly string[];
  size: number;
  unit: number;
  smallest: number;
  transactions: readonly HistoryTransaction[];
  bills: LongBill[];
  scheduled: ScheduledPayment[];
  budgeted: number;
  saved: number;
  treatment: Treatment;
}): CategorySuggestion {
  const months = listed.map(month => {
    const ofMonth = transactions.filter(({ date }) => date.startsWith(month));
    const regular = ofMonth.filter(
      entry =>
        !isLeftOut(entry) &&
        !isYearly(entry) &&
        !known.some(bill => isPaymentOf(bill, entry)),
    );
    return {
      month,
      all: 0 - sum(ofMonth.map(({ amount }) => amount)),
      spent: 0 - sum(regular.map(({ amount }) => amount)),
      transactions: regular,
      // Named, so the page can say what the usual month is without.
      sortedOut: ofMonth.filter(entry => isLeftOut(entry) && entry.amount < 0),
    };
  });
  const found = findOneOffs(months, smallest).map(entry => ({
    ...entry,
    isCounted: isCounted(entry.id),
  }));
  const oneOffs: OneOff[] = months
    .flatMap(({ month, sortedOut }) => [
      ...sortedOut.map(entry => ({
        id: entry.id,
        date: entry.date,
        month,
        payeeName: entry.payeeName,
        amount: 0 - entry.amount,
        isCounted: false,
      })),
      ...found.filter(entry => entry.month === month),
    ])
    .sort((a, b) => a.month.localeCompare(b.month) || b.amount - a.amount);
  const kept = months.map(
    ({ month, spent }) =>
      spent -
      sum(
        found
          .filter(entry => entry.month === month && !entry.isCounted)
          .map(({ amount }) => amount),
      ),
  );

  // A month that stood out and was called yearly is spread like a bill.
  const seasonal = kept.flatMap((spent, index): LongBill[] => {
    const key = seasonalMonthId(id, months[index].month);
    if (kindOf(key) !== 'yearly') return [];
    const { middle } = getLimit(
      kept.filter((_, other) => other !== index),
      smallest,
    );
    const extra = Math.round(spent - middle);
    if (extra <= 0) return [];
    kept[index] -= extra;
    return [
      {
        key,
        name: null,
        payee: null,
        scheduleId: null,
        category: id,
        amount: extra,
        everyMonths: 12,
        nextDate: null,
      },
    ];
  });
  const bills = [...known, ...seasonal];

  const window = kept.slice(-size);
  const full = listed.slice(-size);
  const usual =
    window.length === 0
      ? null
      : {
          average: Math.round(sum(window) / window.length),
          low: Math.min(...window),
          high: Math.max(...window),
          median: Math.round(median(window)),
          p25: Math.round(percentile(window, 0.25)),
          p75: Math.round(percentile(window, 0.75)),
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
    window.length > 1 &&
    average > 0 &&
    usual.high - usual.low <= STEADY * average;
  // What is due covers the usual month, so there is nothing to leave room for.
  const isAsScheduled = regularDue > 0 && average <= regularDue * (1 + STEADY);
  const regular = isSteady
    ? roundUp(window[window.length - 1], unit)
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
