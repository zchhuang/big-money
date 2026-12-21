import * as monthUtils from '#shared/months';
import type { CategoryEntity } from '#types/models';

import { getCoverage, getSpendingGroups } from './coverage';
import { findLongBills, isPaymentOf, isSimilar } from './longBills';
import type {
  HistoryTransaction,
  SortItem,
  SortReason,
  SpendingKind,
} from './models';
import { findOneOffs, getLimit, median, MONTHS_TO_COMPARE } from './oneOffs';
import type { SuggestBudgetInput } from './suggestBudget';

/** Of a month's spending; less than this is too small to ask about. */
const SMALL_SHARE = 0.025;
/** The rest of a quiet category comes to less than this share of the one. */
const QUIET = 0.1;
const DAYS_IN_YEAR = 365;
/** How far from a year apart two payments of a yearly cost may be. */
const DAYS_OFF = 20;

/**
 * The key a month that stood out in a category is sorted by. It is many
 * purchases rather than one, so no transaction id names it. Sorting it
 * `yearly` spreads what the month had above the others over twelve months;
 * it never moves a transaction.
 */
export function seasonalMonthId(category: string, month: string) {
  return `month:${category}:${month}`;
}

export type FindSortItemsInput = Pick<
  SuggestBudgetInput,
  | 'groups'
  | 'month'
  | 'today'
  | 'unit'
  | 'transactions'
  | 'olderAccounts'
  | 'outsideGroups'
> & {
  /**
   * Also ask about the month `today` is in, against the full ones. Setup
   * does not: a month still running says nothing of a usual one.
   */
  withRunningMonth?: boolean;
};

const spentIn = (entries: readonly HistoryTransaction[]) =>
  entries.reduce((total, { amount }) => total - amount, 0);

const monthOf = ({ date }: Pick<HistoryTransaction, 'date'>) =>
  date.slice(0, 7);

/**
 * The payments of the last twelve full months that setup asks about, each with
 * what the app would answer and why. Nothing here is applied: a payment is
 * sorted only by the person's choice (L064). Largest first.
 */
export function findSortItems({
  groups,
  month,
  today,
  unit,
  transactions,
  olderAccounts,
  outsideGroups,
  withRunningMonth = false,
}: FindSortItemsInput): SortItem[] {
  const { full } = getCoverage({ transactions, olderAccounts, month, today });
  if (full.length === 0) return [];
  const running = withRunningMonth ? monthUtils.monthFromDate(today) : null;
  const inAsked = new Set(running == null ? full : [...full, running]);
  const spendingIds = new Set(
    getSpendingGroups(groups, outsideGroups).flatMap(group =>
      group.categories.map(({ id }) => id),
    ),
  );
  const spending = transactions.filter(
    ({ category, isStartingBalance }) =>
      category != null && spendingIds.has(category) && !isStartingBalance,
  );

  const items: SortItem[] = [];
  const ask = (
    entry: HistoryTransaction,
    suggested: SortItem['suggested'],
    reason: SortReason,
  ) =>
    items.push({
      transactionId: entry.id,
      date: entry.date,
      month: monthOf(entry),
      amount: 0 - entry.amount,
      payeeName: entry.payeeName,
      category: entry.category,
      suggested,
      reason,
    });

  // Money moved to the person's own accounts off budget is never spending.
  for (const entry of spending) {
    if (
      entry.isToOffBudget === true &&
      entry.amount < 0 &&
      inAsked.has(monthOf(entry))
    ) {
      ask(entry, 'moved', { type: 'offBudgetTransfer' });
    }
  }

  const rest = spending.filter(entry => entry.isToOffBudget !== true);
  const smallest = Math.max(
    unit,
    SMALL_SHARE *
      median(
        full.map(entry =>
          spentIn(rest.filter(other => monthOf(other) === entry)),
        ),
      ),
  );
  // Bills that come every few months are spread already. A yearly one is
  // still asked about: confirmed, it becomes a yearly schedule (D6).
  const bills = findLongBills(rest, smallest);
  const isOftenBill = (entry: HistoryTransaction) =>
    bills.some(bill => bill.everyMonths < 12 && isPaymentOf(bill, entry));

  const byCategory = new Map<string, HistoryTransaction[]>();
  for (const entry of rest) {
    byCategory.set(entry.category!, [
      ...(byCategory.get(entry.category!) ?? []),
      entry,
    ]);
  }

  for (const [category, entries] of byCategory) {
    const asked = new Set<string>();
    const isAskable = (entry: HistoryTransaction) =>
      entry.amount < 0 &&
      entry.schedule == null &&
      0 - entry.amount >= smallest &&
      inAsked.has(monthOf(entry)) &&
      !isOftenBill(entry);
    const yearly = (entry: HistoryTransaction, reason: SortReason) => {
      asked.add(entry.id);
      ask(entry, 'yearly', reason);
    };

    // The same payee, about the same, a year before: a yearly cost.
    for (const entry of entries.filter(isAskable)) {
      const previous = entries.find(
        other =>
          other.payee != null &&
          other.payee === entry.payee &&
          other.date < entry.date &&
          isSimilar(other.amount, entry.amount) &&
          Math.abs(
            monthUtils.differenceInCalendarDays(entry.date, other.date) -
              DAYS_IN_YEAR,
          ) <= DAYS_OFF,
      );
      // Paid in between too, it comes more often: rent, not a yearly cost.
      const isMoreOften =
        previous != null &&
        entries.some(
          other =>
            other.payee === entry.payee &&
            other.date > previous.date &&
            other.date < entry.date,
        );
      if (previous && !isMoreOften) {
        yearly(entry, { type: 'aYearApart', previousDate: previous.date });
      }
    }

    // One payment and next to nothing else in a year: likely yearly.
    const inYear = entries.filter(entry => inAsked.has(monthOf(entry)));
    const largest = [...inYear].sort((a, b) => a.amount - b.amount)[0];
    if (
      largest != null &&
      isAskable(largest) &&
      !asked.has(largest.id) &&
      spentIn(inYear) + largest.amount < QUIET * (0 - largest.amount)
    ) {
      yearly(largest, { type: 'onlyPaymentInCategory', months: full.length });
    }

    const toMonth = (entry: string) => {
      const regular = entries.filter(
        other =>
          monthOf(other) === entry &&
          !asked.has(other.id) &&
          !bills.some(bill => isPaymentOf(bill, other)),
      );
      return { month: entry, spent: spentIn(regular), transactions: regular };
    };
    const months = full.map(toMonth);
    // The running month is held against the full ones, and not they to it.
    const oneOffs = [
      ...findOneOffs(months, smallest),
      ...(running == null || full.length < MONTHS_TO_COMPARE
        ? []
        : findOneOffs([...months, toMonth(running)], smallest).filter(
            found => found.month === running,
          )),
    ];
    const kept = months.map(
      ({ month: entry, spent }) =>
        spent -
        oneOffs
          .filter(found => found.month === entry)
          .reduce((total, { amount }) => total + amount, 0),
    );

    // One purchase far above what the category's months usually are.
    for (const found of oneOffs) {
      const { middle } = getLimit(
        months.filter(m => m.month !== found.month).map(m => m.spent),
        smallest,
      );
      ask(
        entries.find(({ id }) => id === found.id)!,
        'oneOff',
        {
          type: 'farAboveUsual',
          times: middle < unit ? null : Math.round(found.amount / middle),
        },
      );
    }

    // A month far above the rest with many purchases: usual, or seasonal.
    if (full.length < MONTHS_TO_COMPARE) continue;
    kept.forEach((spent, index) => {
      const { middle, limit } = getLimit(
        kept.filter((_, other) => other !== index),
        smallest,
      );
      if (middle <= 0 || spent <= limit) return;
      const entry = full[index];
      items.push({
        transactionId: seasonalMonthId(category, entry),
        date: monthUtils.firstDayOfMonth(entry),
        month: entry,
        amount: Math.round(spent - middle),
        payeeName: null,
        category,
        suggested: 'usual',
        reason: { type: 'seasonalMonth', usual: Math.round(middle) },
      });
    });
  }

  return items.sort(
    (a, b) => b.amount - a.amount || a.date.localeCompare(b.date),
  );
}

/** A payment older than this is not new: setup looks back further. */
export const NEW_PAYMENT_DAYS = 30;

/** A new payment Needs you asks about, with what the app would answer. */
export type NewPaymentItem = SortItem & {
  category: CategoryEntity['id'];
  suggested: 'oneOff' | 'moved';
};

/**
 * The payments of the last days that look like a one-off or money moved, and
 * that the person has not answered for. Newest first. Yearly costs and months
 * that stand out are left to setup, which sees a whole year at once. One like
 * an earlier payment to the same payee is a bill or a habit, not a one-off: a
 * new monthly bill has mostly empty months before it.
 */
export function findNewPayments({
  sorted,
  dismissed,
  ...input
}: Omit<FindSortItemsInput, 'month' | 'withRunningMonth'> & {
  sorted: Readonly<Record<string, SpendingKind>>;
  dismissed: ReadonlySet<string>;
}): NewPaymentItem[] {
  const oldest = monthUtils.subDays(input.today, NEW_PAYMENT_DAYS);
  const paymentOf = new Map(input.transactions.map(entry => [entry.id, entry]));
  const isRepeated = ({ transactionId }: SortItem) => {
    const entry = paymentOf.get(transactionId);
    return (
      entry?.payee != null &&
      input.transactions.some(
        other =>
          other.payee === entry.payee &&
          other.category === entry.category &&
          other.date < entry.date &&
          isSimilar(other.amount, entry.amount),
      )
    );
  };
  return findSortItems({
    ...input,
    month: monthUtils.monthFromDate(input.today),
    withRunningMonth: true,
  })
    .filter(
      (item): item is NewPaymentItem =>
        ((item.reason.type === 'farAboveUsual' && !isRepeated(item)) ||
          item.reason.type === 'offBudgetTransfer') &&
        item.category != null &&
        item.date >= oldest &&
        item.date <= input.today &&
        !Object.hasOwn(sorted, item.transactionId) &&
        !dismissed.has(item.transactionId),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);
}
