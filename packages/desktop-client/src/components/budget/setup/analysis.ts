import * as monthUtils from '@actual-app/core/shared/months';
import type {
  CategoryMonth,
  CategorySuggestion,
  HistoryTransaction,
  SetupPlan,
  SortItem,
  SpendingKind,
  SuggestedBudget,
} from '@actual-app/core/shared/suggested-budget/models';
import {
  median,
  MONTHS_TO_COMPARE,
} from '@actual-app/core/shared/suggested-budget/oneOffs';
import type {
  CategoryEntity,
  CategoryGroupEntity,
} from '@actual-app/core/types/models';

/** Setup reads this many full months, to see what comes once a year. */
export const LOOK_BACK_MONTHS = 12;
/** Of a month's spending; a payment below this is not worth asking about. */
const SMALL_SHARE = 0.025;

/** What the person said each sorted payment is, by transaction id. */
export type Choices = Readonly<Record<string, SpendingKind>>;

/** A payment kept out of a category's usual month. `amount` is positive. */
export type LeftOutPayment = {
  id: string;
  month: string;
  date: string;
  payeeName: string | null;
  amount: number;
  kind: Exclude<SpendingKind, 'usual'>;
  /** The person chose it; otherwise it is what the app suggested. */
  isChosen: boolean;
};

/** One category as setup shows it, with what was sorted taken into account. */
export type SetupCategory = {
  id: CategoryEntity['id'];
  name: string;
  /** What the starter budget's calculation said, from the payments left. */
  base: CategorySuggestion;
  /** The amount to suggest: the calculation's, plus yearly costs spread. */
  amount: number;
  /** The usual months, with what was left out put back on top. */
  months: CategoryMonth[];
  usual: {
    average: number;
    median: number;
    low: number;
    high: number;
  } | null;
  /** In the usual months: one-offs and moved money. */
  leftOut: LeftOutPayment[];
  /** Payments taken as yearly, with what each takes of a month. */
  yearly: Array<{ item: SortItem; perMonth: number; isChosen: boolean }>;
  /** Every payment to sort in this category, over the twelve months. */
  items: SortItem[];
};

export type SetupGroup = {
  id: CategoryGroupEntity['id'];
  name: string;
  categories: SetupCategory[];
};

const sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);

function roundUp(value: number, step: number) {
  return value <= 0 ? 0 : Math.ceil(value / step) * step;
}

/** The kind a payment counts as: the person's choice, or the suggestion. */
export function kindOf(item: SortItem, choices: Choices): SpendingKind {
  return choices[item.transactionId] ?? item.suggested;
}

export function isChosen(item: SortItem, choices: Choices) {
  return item.transactionId in choices;
}

/**
 * The full months setup looks back over, oldest first: up to twelve, ending
 * with the last month finished before the one to budget.
 */
export function getLookBackMonths({
  firstFull,
  month,
  today,
}: {
  firstFull: string | null;
  month: string;
  today: string;
}): string[] {
  if (firstFull == null) return [];
  const current = monthUtils.monthFromDate(today);
  const last = monthUtils.prevMonth(month < current ? month : current);
  if (last < firstFull) return [];
  const earliest = monthUtils.subMonths(last, LOOK_BACK_MONTHS - 1);
  return monthUtils.rangeInclusive(
    earliest < firstFull ? firstFull : earliest,
    last,
  );
}

/** Fewer full months than this show nothing to sort: Sort is skipped. */
export function hasEnoughHistory(months: readonly string[]) {
  return months.length >= MONTHS_TO_COMPARE;
}

/** The spending categories, as the calculation counts them. */
export function getSpendingIds(groups: readonly CategoryGroupEntity[]) {
  return new Set(
    groups
      .filter(group => !group.is_income && !group.hidden)
      .flatMap(group =>
        (group.categories ?? [])
          .filter(category => !category.hidden)
          .map(({ id }) => id),
      ),
  );
}

function isSpending(
  entry: HistoryTransaction,
  spendingIds: ReadonlySet<string>,
) {
  return (
    entry.category != null &&
    spendingIds.has(entry.category) &&
    !entry.isStartingBalance
  );
}

/**
 * The payments setup asks about, until the calculation finds them itself
 * (track T1's `findSortItems`): money moved to an off-budget account, the one
 * payment of an otherwise quiet category, and the one-offs the starter budget
 * already finds. Nothing here is sorted: each only carries a suggestion.
 */
export function findSortItemsInterim({
  transactions,
  months,
  spendingIds,
  offBudgetPayees,
  suggestion,
  unit,
}: {
  transactions: readonly HistoryTransaction[];
  months: readonly string[];
  spendingIds: ReadonlySet<string>;
  /** The payees that stand for an off-budget account, with its name. */
  offBudgetPayees: ReadonlyMap<string, string>;
  suggestion: SuggestedBudget;
  unit: number;
}): SortItem[] {
  if (!hasEnoughHistory(months)) return [];
  const inMonths = transactions.filter(
    entry =>
      isSpending(entry, spendingIds) && months.includes(entry.date.slice(0, 7)),
  );
  const monthly = months.map(
    month =>
      0 -
      sum(
        inMonths
          .filter(({ date }) => date.startsWith(month))
          .map(({ amount }) => amount),
      ),
  );
  const smallest = Math.max(unit, SMALL_SHARE * median(monthly));
  const toItem = (
    entry: HistoryTransaction,
    suggested: SpendingKind,
    reason: SortItem['reason'],
  ): SortItem => ({
    transactionId: entry.id,
    date: entry.date,
    month: entry.date.slice(0, 7),
    amount: 0 - entry.amount,
    payeeName: entry.payeeName,
    category: entry.category,
    suggested,
    reason,
  });

  const moved = inMonths
    .filter(
      entry =>
        entry.amount < 0 &&
        entry.payee != null &&
        offBudgetPayees.has(entry.payee),
    )
    .map(entry => ({
      ...toItem(entry, 'moved', { type: 'offBudgetTransfer' }),
      // A transfer's payee is the account, and has no name of its own.
      payeeName: entry.payeeName || offBudgetPayees.get(entry.payee!) || null,
    }));
  const found = new Set(moved.map(({ transactionId }) => transactionId));

  const byCategory = new Map<string, HistoryTransaction[]>();
  for (const entry of inMonths) {
    if (found.has(entry.id)) continue;
    const list = byCategory.get(entry.category!) ?? [];
    list.push(entry);
    byCategory.set(entry.category!, list);
  }
  const alone = [...byCategory.values()]
    .filter(
      list =>
        list.length === 1 &&
        list[0].amount < 0 &&
        0 - list[0].amount >= smallest,
    )
    .map(([entry]) =>
      toItem(entry, 'yearly', {
        type: 'onlyPaymentInCategory',
        months: months.length,
      }),
    );
  for (const { transactionId } of alone) found.add(transactionId);

  const farAbove = suggestion.groups
    .flatMap(({ categories }) => categories)
    .flatMap(category =>
      category.oneOffs
        .filter(({ id }) => !found.has(id))
        .map(oneOff => {
          const entry = inMonths.find(({ id }) => id === oneOff.id);
          const usual = Math.max(unit, category.usual?.average ?? 0);
          return entry
            ? toItem(entry, 'oneOff', {
                type: 'farAboveUsual',
                times: Math.round(oneOff.amount / usual),
              })
            : null;
        }),
    )
    .filter((item): item is SortItem => item != null);

  return [...moved, ...alone, ...farAbove].sort((a, b) =>
    a.date === b.date ? b.amount - a.amount : a.date.localeCompare(b.date),
  );
}

/**
 * What the calculation is given once payments are sorted: what is not usual
 * leaves the history, and one-offs called usual are counted.
 */
export function applyChoices({
  transactions,
  items,
  choices,
}: {
  transactions: readonly HistoryTransaction[];
  items: readonly SortItem[];
  choices: Choices;
}) {
  const leftOut = new Set(
    items
      .filter(item => kindOf(item, choices) !== 'usual')
      .map(({ transactionId }) => transactionId),
  );
  return {
    transactions: transactions.filter(({ id }) => !leftOut.has(id)),
    countedOneOffs: new Set(
      items
        .filter(item => kindOf(item, choices) === 'usual')
        .map(({ transactionId }) => transactionId),
    ),
  };
}

function emptySuggestion(
  category: CategoryEntity,
  budgeted: number,
): CategorySuggestion {
  return {
    id: category.id,
    name: category.name,
    amount: 0,
    basis: 'nothing',
    usual: null,
    months: [],
    oneOffs: [],
    bills: [],
    scheduled: [],
    budgeted,
    isReady: false,
  };
}

/** A year's payment spread over its months, rounded up to a whole unit. */
export function getYearlyShare(amount: number, unit: number) {
  return roundUp(amount / 12, unit);
}

/**
 * The categories to budget, by group, from the calculation run on the sorted
 * history: what was left out is put back on top of its month, and yearly
 * payments add their share to the amount.
 */
export function toSetupGroups({
  groups,
  suggestion,
  items,
  choices,
  budgeted,
  unit,
}: {
  groups: readonly CategoryGroupEntity[];
  suggestion: SuggestedBudget;
  items: readonly SortItem[];
  choices: Choices;
  budgeted: Readonly<Record<string, number>>;
  unit: number;
}): SetupGroup[] {
  const suggested = new Map(
    suggestion.groups
      .flatMap(({ categories }) => categories)
      .map(category => [category.id, category]),
  );
  return groups
    .filter(group => !group.is_income && !group.hidden)
    .map(group => ({
      id: group.id,
      name: group.name,
      categories: (group.categories ?? [])
        .filter(category => !category.hidden)
        .map(category =>
          toSetupCategory(
            suggested.get(category.id) ??
              emptySuggestion(category, budgeted[category.id] ?? 0),
            items.filter(item => item.category === category.id),
            choices,
            unit,
          ),
        )
        .filter(
          category =>
            category.amount > 0 ||
            category.base.budgeted !== 0 ||
            category.items.length > 0 ||
            category.months.some(({ spent }) => spent !== 0),
        ),
    }))
    .filter(({ categories }) => categories.length > 0);
}

function toSetupCategory(
  base: CategorySuggestion,
  items: SortItem[],
  choices: Choices,
  unit: number,
): SetupCategory {
  const inMonths = new Set(base.months.map(({ month }) => month));
  const sorted: LeftOutPayment[] = items
    .filter(item => inMonths.has(item.month))
    .flatMap(item => {
      const kind = kindOf(item, choices);
      return kind === 'oneOff' || kind === 'moved'
        ? [
            {
              id: item.transactionId,
              month: item.month,
              date: item.date,
              payeeName: item.payeeName,
              amount: item.amount,
              kind,
              isChosen: isChosen(item, choices),
            },
          ]
        : [];
    });
  // What the calculation itself left out, besides what was sorted.
  const found: LeftOutPayment[] = base.oneOffs
    .filter(
      ({ id, isCounted }) =>
        !isCounted && !items.some(item => item.transactionId === id),
    )
    .map(({ id, month, date, payeeName, amount }) => ({
      id,
      month,
      date,
      payeeName,
      amount,
      kind: 'oneOff',
      isChosen: false,
    }));
  const removed = (month: string) =>
    sum(
      items
        .filter(
          item => item.month === month && kindOf(item, choices) !== 'usual',
        )
        .map(({ amount }) => amount),
    );
  const months = base.months.map(entry => ({
    month: entry.month,
    spent: entry.spent + removed(entry.month),
    leftOut: entry.leftOut + removed(entry.month),
  }));
  const kept = base.months.map(({ spent, leftOut }) => spent - leftOut);
  const yearly = items
    .filter(item => kindOf(item, choices) === 'yearly')
    .map(item => ({
      item,
      perMonth: getYearlyShare(item.amount, unit),
      isChosen: isChosen(item, choices),
    }));

  return {
    id: base.id,
    name: base.name,
    base,
    amount: base.amount + sum(yearly.map(({ perMonth }) => perMonth)),
    months,
    usual:
      base.usual == null || kept.length === 0
        ? null
        : { ...base.usual, median: Math.round(median(kept)) },
    leftOut: [...sorted, ...found].sort((a, b) => a.date.localeCompare(b.date)),
    yearly,
    items,
  };
}

/** What each month of the look back is made of, by kind. Positive cents. */
export type LookBackMonth = {
  month: string;
  /** History starts after its first day, so it is not counted. */
  isPartial: boolean;
  /** In the window a usual month is worked out from. */
  isUsualMonth: boolean;
  total: number;
  byKind: Record<SpendingKind, number>;
};

export function getLookBackColumns({
  transactions,
  months,
  partial,
  usualMonths,
  spendingIds,
  items,
  choices,
}: {
  transactions: readonly HistoryTransaction[];
  months: readonly string[];
  partial: string | null;
  usualMonths: readonly string[];
  spendingIds: ReadonlySet<string>;
  items: readonly SortItem[];
  choices: Choices;
}): LookBackMonth[] {
  const shown =
    partial != null && !months.includes(partial) && partial < (months[0] ?? '')
      ? [partial, ...months]
      : months;
  return shown.map(month => {
    const spent =
      0 -
      sum(
        transactions
          .filter(
            entry =>
              isSpending(entry, spendingIds) && entry.date.startsWith(month),
          )
          .map(({ amount }) => amount),
      );
    const byKind: Record<SpendingKind, number> = {
      usual: 0,
      yearly: 0,
      oneOff: 0,
      moved: 0,
    };
    for (const item of items) {
      if (item.month === month) byKind[kindOf(item, choices)] += item.amount;
    }
    byKind.usual = Math.max(
      0,
      spent - byKind.yearly - byKind.oneOff - byKind.moved,
    );
    return {
      month,
      isPartial: month === partial,
      isUsualMonth: usualMonths.includes(month),
      total: Math.max(0, spent),
      byKind,
    };
  });
}

/** The past payments that move to the group outside the month if asked. */
export function getPaymentsToMove(
  items: readonly SortItem[],
  choices: Choices,
) {
  return items.filter(
    item =>
      isChosen(item, choices) &&
      (choices[item.transactionId] === 'oneOff' ||
        choices[item.transactionId] === 'moved'),
  );
}

/** The payments the person confirmed as yearly. */
export function getChosenYearly(items: readonly SortItem[], choices: Choices) {
  return items.filter(
    item => item.category != null && choices[item.transactionId] === 'yearly',
  );
}

/** A year after a date; February 29 becomes the 28th. */
export function aYearAfter(date: string) {
  const next = `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;
  return next.endsWith('-02-29') ? next.replace(/-29$/, '-28') : next;
}

/** The amount each category gets: the person's own, or the suggestion. */
export type AmountEdits = Readonly<Record<string, number>>;

export function amountFor(category: SetupCategory, edits: AmountEdits) {
  return edits[category.id] ?? category.amount;
}

/** Everything one press of Set up writes. */
export function buildSetupPlan({
  month,
  groups,
  edits,
  items,
  choices,
  transactions,
  moveExisting,
}: {
  month: string;
  groups: readonly SetupGroup[];
  edits: AmountEdits;
  items: readonly SortItem[];
  choices: Choices;
  transactions: readonly HistoryTransaction[];
  moveExisting: boolean;
}): SetupPlan {
  const payeeOf = new Map(transactions.map(({ id, payee }) => [id, payee]));
  return {
    month,
    amounts: groups
      .flatMap(({ categories }) => categories)
      .filter(
        category =>
          amountFor(category, edits) > 0 ||
          category.base.budgeted !== amountFor(category, edits),
      )
      .map(category => ({
        category: category.id,
        amount: amountFor(category, edits),
        was: category.base.budgeted,
      })),
    choices: items
      .filter(item => isChosen(item, choices))
      .map(item => ({
        transactionId: item.transactionId,
        kind: choices[item.transactionId],
      })),
    yearly: getChosenYearly(items, choices).map(item => ({
      transactionId: item.transactionId,
      payee: payeeOf.get(item.transactionId) ?? null,
      category: item.category!,
      amount: item.amount,
      nextDate: aYearAfter(item.date),
    })),
    moveExisting,
  };
}
