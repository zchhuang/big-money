import type { CategoryEntity, CategoryGroupEntity } from '#types/models';

/** One of the budget's transactions, or one part of a split. Signed cents. */
export type HistoryTransaction = {
  id: string;
  date: string;
  amount: number;
  account: string;
  category: CategoryEntity['id'] | null;
  payee: string | null;
  payeeName: string | null;
  schedule: string | null;
  transferId: string | null;
  isStartingBalance: boolean;
  /**
   * A transfer whose other account is off budget, such as a brokerage: money
   * moved, not spent (L064, D2). Absent where it was not read.
   */
  isToOffBudget?: boolean;
};

/** A scheduled payment of the month to budget. `amount` is positive. */
export type ScheduledPayment = {
  scheduleId: string;
  name: string | null;
  date: string;
  amount: number;
  /** Null when nothing says which category it belongs to. */
  category: CategoryEntity['id'] | null;
};

/** A bill that comes less often than every month. `amount` is positive. */
export type LongBill = {
  key: string;
  name: string | null;
  payee: string | null;
  scheduleId: string | null;
  category: CategoryEntity['id'];
  amount: number;
  everyMonths: number;
  /** Null for one only seen in the history. */
  nextDate: string | null;
};

/** A purchase that puts its month out of line. `amount` is positive. */
export type OneOff = {
  id: string;
  date: string;
  month: string;
  payeeName: string | null;
  amount: number;
  /** The person wants it in the usual month all the same. */
  isCounted: boolean;
};

export type CategoryMonth = {
  month: string;
  /** Refunds are taken off, so it can be below zero. */
  spent: number;
  /** The part of it that one-offs left out and spread bills account for. */
  leftOut: number;
};

/**
 * What decided the amount:
 * - `steady`: the same every month.
 * - `usual`: the average month, with some room.
 * - `bill`: bills that are spread over the months.
 * - `scheduled`: a payment due in the month is more than the rest.
 * - `nothing`: no spending besides one-offs, or none at all.
 */
export type SuggestionBasis =
  | 'steady'
  | 'usual'
  | 'bill'
  | 'scheduled'
  | 'nothing';

export type CategorySuggestion = {
  id: CategoryEntity['id'];
  name: string;
  amount: number;
  basis: SuggestionBasis;
  /**
   * Over the full months of the window, without what is left out or spread.
   * The median and the quartiles are shown beside the average as facts (D5).
   */
  usual: {
    average: number;
    low: number;
    high: number;
    median: number;
    p25: number;
    p75: number;
  } | null;
  months: CategoryMonth[];
  oneOffs: OneOff[];
  bills: LongBill[];
  scheduled: ScheduledPayment[];
  /** What the month has now. */
  budgeted: number;
  /** Good to apply as it is: well founded, and nothing is budgeted yet. */
  isReady: boolean;
};

export type SuggestedGroup = {
  id: CategoryGroupEntity['id'];
  name: string;
  categories: CategorySuggestion[];
};

export type HistoryMonth = {
  month: string;
  /** Only full months count. `partial`: history starts in it. */
  kind: 'partial' | 'full' | 'soFar';
  spent: number;
  leftOut: number;
};

export type HistoryCoverage = {
  /** In order, the last one first finished month before the one to budget. */
  full: string[];
  /** The first whole one, which may still be running. Null without history. */
  firstFull: string | null;
  /** The month history starts in, when it starts after its first day. */
  partial: { month: string; start: string; account: string } | null;
};

export type SuggestedBudget = {
  month: string;
  coverage: HistoryCoverage;
  months: HistoryMonth[];
  groups: SuggestedGroup[];
  /** What a usual month comes to, spread bills included. Null: unknown. */
  usualMonth: number | null;
  /** An average full month's income. Null without any. */
  usualIncome: number | null;
  /** Spending in the full months that has no category yet. */
  uncategorized: { count: number; perMonth: number };
  /** Payments due in the month that no category is known for. */
  unplaced: ScheduledPayment[];
};

/**
 * What a large or unusual payment turned out to be, as the person said in
 * budget setup (L064):
 * - `usual`: ordinary spending, in the monthly amount.
 * - `yearly`: comes again every year or so; spread over the months.
 * - `oneOff`: spending that is not expected again; outside the month.
 * - `moved`: money moved to the person's own accounts, never spending.
 */
export type SpendingKind = 'usual' | 'yearly' | 'oneOff' | 'moved';

/** Why setup asks about a payment. Words are the page's; these are facts. */
export type SortReason =
  | { type: 'offBudgetTransfer' }
  | { type: 'onlyPaymentInCategory'; months: number }
  | { type: 'aYearApart'; previousDate: string }
  /** `times` a usual month; null when most months have nothing. */
  | { type: 'farAboveUsual'; times: number | null }
  | { type: 'seasonalMonth'; usual: number };

/** A payment setup asks about. `amount` is positive. Never sorted unasked. */
export type SortItem = {
  transactionId: string;
  date: string;
  month: string;
  amount: number;
  payeeName: string | null;
  category: CategoryEntity['id'] | null;
  /** What the app would answer; shown, never applied without a choice. */
  suggested: SpendingKind;
  reason: SortReason;
};

/** The person's answer for one payment. */
export type SortChoice = { transactionId: string; kind: SpendingKind };

/** A payment confirmed as yearly: setup makes a yearly schedule from it. */
export type YearlyCost = {
  transactionId: string;
  payee: string | null;
  category: CategoryEntity['id'];
  amount: number;
  /** The next date it is expected on, a year after the one seen. */
  nextDate: string;
};

/** One amount for the month, with what the category had when it was shown. */
export type SetupAmount = {
  category: CategoryEntity['id'];
  amount: number;
  was: number;
};

/** Everything budget setup writes, as one change that Undo takes back. */
export type SetupPlan = {
  /** The one month the amounts are for (L057). */
  month: string;
  amounts: readonly SetupAmount[];
  choices: readonly SortChoice[];
  yearly: readonly YearlyCost[];
  /**
   * Also move the past payments sorted as one-offs or moved money into the
   * group outside the month. Off unless the person confirms it (D7): otherwise
   * they keep their category and are only remembered as sorted.
   */
  moveExisting: boolean;
};

export type SetupResult =
  | { error: 'changed' }
  | {
      error: null;
      /** The group outside the month, made if there was none. */
      groupId: CategoryGroupEntity['id'];
      oneOffCategory: CategoryEntity['id'];
      movedCategory: CategoryEntity['id'];
    };

/**
 * What the person pressed on a new payment in Needs you:
 * - `oneOff`, `moved`: move it to that category outside the month.
 * - `usual`: remember it as ordinary spending.
 * - `yearly`: make a yearly schedule, and remember it as yearly.
 * - `dismissed`: leave it unsorted, and do not ask again.
 */
export type NewPaymentAnswer = SpendingKind | 'dismissed';

export type SortPaymentInput = {
  transactionId: string;
  /** The category it had when it was shown. */
  category: CategoryEntity['id'];
  answer: NewPaymentAnswer;
};
