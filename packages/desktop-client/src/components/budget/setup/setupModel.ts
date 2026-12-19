import type {
  CategoryMonth,
  CategorySuggestion,
  HistoryTransaction,
  LongBill,
  SetupPlan,
  SortItem,
  SpendingKind,
  SuggestedBudget,
} from '@actual-app/core/shared/suggested-budget/models';
import { MONTHS_TO_COMPARE } from '@actual-app/core/shared/suggested-budget/oneOffs';
import type { CategoryGroupEntity } from '@actual-app/core/types/models';

/** Setup reads this many full months, to see what comes once a year. */
export const LOOK_BACK_MONTHS = 12;
/** The months a usual one can be worked out from (D4). */
export const WINDOWS = [3, 6, 12] as const;
export const DEFAULT_WINDOW = 6;

/** What the person said each sorted payment is, by transaction id. */
export type Choices = Readonly<Record<string, SpendingKind>>;

/** The kind a payment counts as: the person's choice, or the suggestion. */
export function kindOf(item: SortItem, choices: Choices): SpendingKind {
  return choices[item.transactionId] ?? item.suggested;
}

export function isChosen(item: SortItem, choices: Choices) {
  return item.transactionId in choices;
}

/** A month that stood out: many purchases, no single payment to schedule. */
export function isSeasonal(item: SortItem) {
  return item.reason.type === 'seasonalMonth';
}

/** Fewer full months than this show nothing to sort: Sort is skipped. */
export function hasEnoughHistory(fullMonths: number) {
  return fullMonths >= MONTHS_TO_COMPARE;
}

/**
 * What the calculation is told about each payment to sort: the person's
 * choice, or until they choose, the suggestion, so the amounts show what the
 * suggestions would give.
 */
export function getSorted(
  items: readonly SortItem[],
  choices: Choices,
): Record<string, SpendingKind> {
  return Object.fromEntries(
    items.map(item => [item.transactionId, kindOf(item, choices)]),
  );
}

/** A payment kept out of a category's usual month. `amount` is positive. */
export type LeftOutPayment = {
  id: string;
  month: string;
  date: string;
  payeeName: string | null;
  amount: number;
  kind: 'oneOff' | 'moved';
  /** The person chose it; otherwise it is what the app suggested. */
  isChosen: boolean;
};

/** A cost spread over twelve months because it was sorted as yearly. */
export type SpreadYearly = {
  key: string;
  name: string | null;
  amount: number;
  perMonth: number;
  isChosen: boolean;
};

/** One category as setup shows it, from the calculation on the sorted year. */
export type SetupCategory = {
  id: string;
  name: string;
  base: CategorySuggestion;
  amount: number;
  /** All the months looked back over, with what was left out of each. */
  months: CategoryMonth[];
  /** How many of the last months a usual one comes from. */
  usualMonths: number;
  usual: CategorySuggestion['usual'];
  leftOut: LeftOutPayment[];
  yearly: SpreadYearly[];
  /** Every payment to sort in this category. */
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

/** What a yearly cost takes of a month, as the calculation adds it. */
export function getYearlyShare(
  bill: Pick<LongBill, 'amount' | 'everyMonths'>,
  unit: number,
) {
  // As the calculation's `getMonthlyShare`, rounded up as it adds it.
  return roundUp(Math.round(bill.amount / bill.everyMonths), unit);
}

/** The bill a sorted payment or month becomes, by the calculation's key. */
function sortedKey(item: SortItem) {
  return isSeasonal(item) ? item.transactionId : `sorted/${item.transactionId}`;
}

/** The categories to budget, by group, as the calculation gives them. */
export function toSetupGroups({
  suggestion,
  items,
  choices,
  unit,
}: {
  suggestion: SuggestedBudget;
  items: readonly SortItem[];
  choices: Choices;
  unit: number;
}): SetupGroup[] {
  const usualMonths = suggestion.coverage.full.length;
  return suggestion.groups.map(group => ({
    id: group.id,
    name: group.name,
    categories: group.categories.map(base => {
      const own = items.filter(item => item.category === base.id);
      const itemOf = (id: string) =>
        own.find(item => item.transactionId === id);
      const byKey = new Map(own.map(item => [sortedKey(item), item]));
      return {
        id: base.id,
        name: base.name,
        base,
        amount: base.amount,
        months: base.months,
        usualMonths,
        usual: base.usual,
        leftOut: base.oneOffs
          .filter(({ isCounted }) => !isCounted)
          .map(payment => {
            const item = itemOf(payment.id);
            return {
              id: payment.id,
              month: payment.month,
              date: payment.date,
              payeeName: item?.payeeName ?? payment.payeeName,
              amount: payment.amount,
              kind:
                item != null && kindOf(item, choices) === 'moved'
                  ? 'moved'
                  : 'oneOff',
              isChosen: item != null && isChosen(item, choices),
            } satisfies LeftOutPayment;
          }),
        yearly: base.bills.flatMap(bill => {
          const item = byKey.get(bill.key);
          return item == null
            ? []
            : [
                {
                  key: bill.key,
                  name: item.payeeName ?? bill.name,
                  amount: bill.amount,
                  perMonth: getYearlyShare(bill, unit),
                  isChosen: isChosen(item, choices),
                },
              ];
        }),
        items: own,
      };
    }),
  }));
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

/** The full months looked back over, oldest first. */
export function getFullMonths(suggestion: SuggestedBudget) {
  return suggestion.months
    .filter(({ kind }) => kind === 'full')
    .map(({ month }) => month);
}

export function getLookBackColumns({
  suggestion,
  items,
  choices,
}: {
  suggestion: SuggestedBudget;
  items: readonly SortItem[];
  choices: Choices;
}): LookBackMonth[] {
  const usual = new Set(suggestion.coverage.full);
  return suggestion.months
    .filter(({ kind }) => kind !== 'soFar')
    .map(({ month, kind, spent }) => {
      const byKind: Record<SpendingKind, number> = {
        usual: 0,
        yearly: 0,
        oneOff: 0,
        moved: 0,
      };
      for (const item of items) {
        if (item.month === month) byKind[kindOf(item, choices)] += item.amount;
      }
      const total = Math.max(0, spent);
      byKind.usual = Math.max(
        0,
        total - byKind.yearly - byKind.oneOff - byKind.moved,
      );
      return {
        month,
        isPartial: kind === 'partial',
        isUsualMonth: usual.has(month),
        total,
        byKind,
      };
    });
}

/** What was sorted out of the usual months, over the whole look back. */
export function getNotUsual(items: readonly SortItem[], choices: Choices) {
  return sum(
    items
      .filter(item => kindOf(item, choices) !== 'usual')
      .map(({ amount }) => amount),
  );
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

/** The payments and months the person confirmed as yearly. */
export function getChosenYearly(items: readonly SortItem[], choices: Choices) {
  return items.filter(
    item => item.category != null && choices[item.transactionId] === 'yearly',
  );
}

/**
 * The yearly costs that become schedules: the payments confirmed as yearly. A
 * month that stood out is many purchases with no payee, so it is only spread.
 */
export function getYearlySchedules(
  items: readonly SortItem[],
  choices: Choices,
) {
  return getChosenYearly(items, choices).filter(item => !isSeasonal(item));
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

/**
 * Everything one press of Set up writes. A month that stood out and was
 * called yearly is remembered as sorted, but it is many purchases with no
 * payee, so it gets no yearly schedule.
 */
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
    yearly: getYearlySchedules(items, choices).map(item => ({
      transactionId: item.transactionId,
      payee: payeeOf.get(item.transactionId) ?? null,
      category: item.category!,
      amount: item.amount,
      nextDate: aYearAfter(item.date),
    })),
    moveExisting,
  };
}
