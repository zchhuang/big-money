import { getScheduleDates } from '#server/schedules/occurrences';
import type { RecurConfig, ScheduleEntity } from '#types/models';

import * as monthUtils from './months';
import { getScheduleKind } from './schedule-kind';
import type { ScheduleAccounts } from './schedule-kind';
import { getMatchingRange, matchPayments } from './schedule-matching';
import { getScheduledAmount } from './schedules';

/** Money leaving, money arriving, or money moved between the owner's accounts. */
export type ScheduleFlow = 'payment' | 'income' | 'transfer';

/**
 * - `unmatched`: the schedule moved past this date and no payment is linked to
 *   it. It was skipped, or paid without being linked; the data cannot say
 *   which, so it is in no total.
 */
export type OccurrenceState =
  | 'paid'
  | 'overdue'
  | 'due'
  | 'upcoming'
  | 'unmatched';

/** A transaction linked to a schedule, as `getLinkedTransactionsQuery` reads it. */
export type ScheduleTransaction = {
  id: string;
  schedule: ScheduleEntity['id'];
  account: string;
  date: string;
  amount: number;
  category?: string | null;
  /** For a part of a split, the whole. */
  parent_id?: string | null;
  /** For a transfer, its other side. */
  transfer_id?: string | null;
};

export type ScheduleOccurrence = {
  scheduleId: ScheduleEntity['id'];
  /** The day it is due; for a payment that fits no due date, the day it was made. */
  date: string;
  state: OccurrenceState;
  flow: ScheduleFlow;
  /** Signed cents. What was paid once paid, else what is expected; null when unknown. */
  amount: number | null;
  /** The amount is an estimate: the schedule says "approximately" or a range. */
  isAbout: boolean;
  /** The expected range, when the schedule has one and it is not paid yet. */
  range: { low: number; high: number } | null;
  transactions: ScheduleTransaction[];
};

export type MonthTotal = {
  /** Signed cents of the known amounts. */
  amount: number;
  count: number;
  /** At least one amount in it is an estimate. */
  isAbout: boolean;
  /** Payments left out of `amount` because theirs is unknown. */
  unknownCount: number;
};

export type ScheduleMonth = {
  month: string;
  /** In date order. The current month also has what was late when it began. */
  occurrences: ScheduleOccurrence[];
  /** Payments only: transfers and income are not spending. */
  paid: MonthTotal;
  /** Payments still to make, overdue ones included. */
  left: MonthTotal;
  /** The part of `left` that is overdue. */
  overdue: MonthTotal;
  received: MonthTotal;
  toCome: MonthTotal;
  /** Payment dates with nothing linked to them; in no other total. */
  unmatched: MonthTotal;
};

export type MonthSchedule = Pick<
  ScheduleEntity,
  'id' | 'completed' | 'kind' | '_amountOp'
> & {
  next_date: string | null;
  _account: string | null;
  _payee: string | null;
  _amount: ScheduleEntity['_amount'] | null;
  _date: RecurConfig | string | null;
};

type ScheduleMonthOptions = {
  schedules: readonly MonthSchedule[];
  /**
   * Every transaction linked to the schedules, whatever the month: which date
   * a payment is for depends on the ones around it.
   */
  transactions: readonly ScheduleTransaction[];
  accounts: ScheduleAccounts;
  /** `YYYY-MM` */
  month: string;
  today: string;
};

const DAYS_IN_PERIOD = { daily: 1, weekly: 7, monthly: 31, yearly: 366 };

/** How far apart a schedule's dates are, about. A single one has a year around it. */
function getPeriodDays({ _date }: MonthSchedule) {
  if (_date == null || typeof _date === 'string') {
    return DAYS_IN_PERIOD.yearly;
  }
  const days = DAYS_IN_PERIOD[_date.frequency] * (_date.interval ?? 1);
  return days / Math.max(1, _date.patterns?.length ?? 1);
}

/**
 * Every scheduled payment of a month, what became of it, and the totals.
 *
 * Each payment is for exactly one date (`matchPayments`), worked out over the
 * schedule's whole history, and counts in that date's month whatever day it was
 * made. The month is only cut out at the end, so every month agrees.
 */
export function getScheduleMonth({
  schedules,
  transactions,
  accounts,
  month,
  today,
}: ScheduleMonthOptions): ScheduleMonth {
  const first = monthUtils.firstDayOfMonth(month);
  const last = monthUtils.lastDayOfMonth(month);
  const isCurrentMonth = today >= first && today <= last;
  // The current month takes on what is still owed from before it.
  const isInMonth = ({ date, state }: ScheduleOccurrence) =>
    date >= first ? date <= last : isCurrentMonth && state === 'overdue';

  const occurrences = schedules
    .flatMap(schedule =>
      getOccurrences({
        schedule,
        transactions,
        flow: getFlow(schedule, accounts),
        start: first,
        end: last,
        today,
      }),
    )
    .filter(isInMonth)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const total = (flow: ScheduleFlow, ...states: OccurrenceState[]) =>
    sumOccurrences(
      occurrences.filter(
        occurrence =>
          occurrence.flow === flow && states.includes(occurrence.state),
      ),
    );

  return {
    month,
    occurrences,
    paid: total('payment', 'paid'),
    left: total('payment', 'overdue', 'due', 'upcoming'),
    overdue: total('payment', 'overdue'),
    received: total('income', 'paid'),
    toCome: total('income', 'overdue', 'due', 'upcoming'),
    unmatched: total('payment', 'unmatched'),
  };
}

/**
 * The first date after `after` that a schedule still expects a payment on, for
 * schedules a month has nothing left of. Null when it has no more dates.
 */
export function getNextExpected({
  schedule,
  transactions,
  accounts,
  after,
}: {
  schedule: MonthSchedule;
  /** All that are linked to it; others are passed over. */
  transactions: readonly ScheduleTransaction[];
  accounts: ScheduleAccounts;
  after: string;
}): ScheduleOccurrence | null {
  if (schedule.next_date == null) {
    return null;
  }
  return (
    getOccurrences({
      schedule,
      transactions,
      flow: getFlow(schedule, accounts),
      start: monthUtils.addDays(after, 1),
      end: getEndOfSearch(schedule, transactions, after),
      // Nothing after `after` is late yet.
      today: after,
    }).find(({ date, state }) => date > after && state === 'upcoming') ?? null
  );
}

/** Late enough to have a date nothing paid yet, however far ahead is paid. */
function getEndOfSearch(
  schedule: MonthSchedule,
  transactions: readonly ScheduleTransaction[],
  from: string,
) {
  const { payments } = readPayments(schedule, transactions);
  const lastDay = [from, schedule.next_date, ...payments.map(p => p.date)]
    .filter(date => date != null)
    .reduce((last, date) => (date > last ? date : last));
  return monthUtils.addDays(
    lastDay,
    Math.max(62, Math.ceil(getPeriodDays(schedule) * 2)),
  );
}

export type NextOwed = {
  /** The first date from the one the app waits on that nothing paid yet. */
  date: string;
  /** A payment on that date, or on `today`, would be for it and no other. */
  canPost: boolean;
  canPostToday: boolean;
  /** There is a later date to move on to. */
  canSkip: boolean;
};

/**
 * The only date of a schedule that can be posted or skipped: the app keeps one
 * place per schedule, so dates are dealt with in order. The page offers what
 * this says, and the server asks it again before it changes anything.
 */
export function getNextOwed(options: NextOwedOptions): NextOwed | null {
  const { schedule, transactions, today } = options;
  const known = readPayments(schedule, transactions);
  if (known.owed?.today !== today) {
    known.owed = { today, next: findNextOwed(options) };
  }
  return known.owed.next;
}

type NextOwedOptions = {
  schedule: MonthSchedule;
  /** All that are linked to it; others are passed over. */
  transactions: readonly ScheduleTransaction[];
  today: string;
};

function findNextOwed({
  schedule,
  transactions,
  today,
}: NextOwedOptions): NextOwed | null {
  const { next_date } = schedule;
  if (next_date == null || schedule.completed) {
    return null;
  }
  const end = getEndOfSearch(schedule, transactions, next_date);
  const read = (linked: readonly ScheduleTransaction[]) =>
    getOccurrences({
      schedule,
      transactions: linked,
      flow: 'payment',
      start: next_date,
      end,
      today,
    });

  const owed = read(transactions).find(
    ({ date, state }) => date >= next_date && state !== 'paid',
  );
  if (owed == null) {
    return null;
  }
  const { payments } = readPayments(schedule, transactions);
  const isPaidOn = (date: string) => {
    const payment: ScheduleTransaction = {
      id: 'the-payment-to-post',
      schedule: schedule.id,
      account: schedule._account ?? '',
      date,
      amount: getExpectedAmount(schedule).amount ?? 0,
    };
    return read([...payments, payment]).some(
      occurrence =>
        occurrence.date === owed.date &&
        occurrence.transactions.includes(payment),
    );
  };
  return {
    date: owed.date,
    canPost: isPaidOn(owed.date),
    canPostToday: isPaidOn(today),
    canSkip: getDates(schedule, owed.date, end).some(date => date > owed.date),
  };
}

/**
 * Dates the schedules moved past with no payment linked, in any month. Only
 * from the day a schedule was made, as nothing was expected before it; or, where
 * that is not known, from the first date paid.
 */
export function getUnmatched({
  schedules,
  transactions,
  accounts,
  createdDates,
  start,
  end,
  today,
}: Omit<ScheduleMonthOptions, 'month'> & {
  /** By schedule id. */
  createdDates: Readonly<Record<ScheduleEntity['id'], string>>;
  start: string;
  end: string;
}): ScheduleOccurrence[] {
  return schedules.flatMap(schedule => {
    const { byDate, others } = readPayments(schedule, transactions);
    const began =
      createdDates[schedule.id] ??
      [...byDate.keys(), ...others.map(({ date }) => date)].sort()[0];
    return began == null
      ? []
      : getOccurrences({
          schedule,
          transactions,
          flow: getFlow(schedule, accounts),
          start,
          end,
          today,
        }).filter(
          ({ date, state }) =>
            state === 'unmatched' &&
            date >= began &&
            date >= start &&
            date <= end,
        );
  });
}

export function sumOccurrences(
  occurrences: readonly ScheduleOccurrence[],
): MonthTotal {
  return {
    amount: occurrences.reduce((sum, { amount }) => sum + (amount ?? 0), 0),
    count: occurrences.length,
    isAbout: occurrences.some(({ isAbout }) => isAbout),
    unknownCount: occurrences.filter(({ amount }) => amount == null).length,
  };
}

/**
 * Paying off a loan is a payment, though the money moves between accounts.
 * So is a schedule without an amount: its direction is unknown.
 */
function getFlow(
  schedule: MonthSchedule,
  accounts: ScheduleAccounts,
): ScheduleFlow {
  const kind = getScheduleKind(schedule, accounts)?.kind;
  return kind === 'income' || kind === 'transfer' ? kind : 'payment';
}

type SchedulePayments = {
  payments: ScheduleTransaction[];
  byDate: Map<string, ScheduleTransaction[]>;
  others: ScheduleTransaction[];
  /** See `getNextOwed`, as it was asked last. */
  owed?: { today: string; next: NextOwed | null };
};

/**
 * What was worked out for a list of transactions, for as long as the list is in
 * use: every month and view asks the same of it. Like everything read from a
 * query, the list and the schedules are replaced when they change, not edited.
 */
const readLists = new WeakMap<
  readonly ScheduleTransaction[],
  {
    bySchedule: Map<string, ScheduleTransaction[]>;
    read: WeakMap<MonthSchedule, SchedulePayments>;
  }
>();

/** A schedule's payments and the date each is for, over its whole history. */
function readPayments(
  schedule: MonthSchedule,
  transactions: readonly ScheduleTransaction[],
): SchedulePayments {
  let list = readLists.get(transactions);
  if (list == null) {
    const bySchedule = new Map<string, ScheduleTransaction[]>();
    for (const transaction of transactions) {
      const others = bySchedule.get(transaction.schedule);
      if (others) {
        others.push(transaction);
      } else {
        bySchedule.set(transaction.schedule, [transaction]);
      }
    }
    list = { bySchedule, read: new WeakMap() };
    readLists.set(transactions, list);
  }
  const known = list.read.get(schedule);
  if (known) {
    return known;
  }

  const { next_date } = schedule;
  const payments = getPayments(
    schedule,
    list.bySchedule.get(schedule.id) ?? [],
  );
  const periodDays = getPeriodDays(schedule);
  const range = getMatchingRange(payments, periodDays);
  const ends = [next_date, range?.start, range?.end]
    .filter(date => date != null)
    .sort();
  const result = {
    payments,
    ...matchPayments({
      payments,
      dates: range ? getDates(schedule, ends[0], ends[ends.length - 1]) : [],
      periodDays,
      waitingDate: next_date,
      firstDate:
        typeof schedule._date === 'object'
          ? (schedule._date?.start ?? null)
          : null,
      expectedAmount: getExpectedAmount(schedule).amount,
    }),
  };
  list.read.set(schedule, result);
  return result;
}

/** A schedule's dates from `start` to `end`, and what is owed from before. */
function getOccurrences({
  schedule,
  transactions,
  flow,
  start,
  end,
  today,
}: {
  schedule: MonthSchedule;
  transactions: readonly ScheduleTransaction[];
  flow: ScheduleFlow;
  start: string;
  end: string;
  today: string;
}): ScheduleOccurrence[] {
  const { next_date } = schedule;
  const { payments, byDate, others } = readPayments(schedule, transactions);
  const dates = getDates(
    schedule,
    next_date != null && next_date < start ? next_date : start,
    next_date != null && next_date > end ? next_date : end,
  );

  // Nothing says which way a schedule without an amount goes until money moves.
  const latest = payments.reduce<ScheduleTransaction | null>(
    (last, payment) =>
      last == null || payment.date > last.date ? payment : last,
    null,
  );
  const getFlowOf = (amount: number | undefined) =>
    schedule._amount == null &&
    schedule.kind == null &&
    flow === 'payment' &&
    (amount ?? 0) > 0
      ? 'income'
      : flow;

  const getPaid = (
    date: string,
    paidBy: ScheduleTransaction[],
  ): ScheduleOccurrence => {
    const amount = paidBy.reduce((sum, payment) => sum + payment.amount, 0);
    return {
      scheduleId: schedule.id,
      date,
      state: 'paid',
      flow: getFlowOf(amount),
      amount,
      isAbout: false,
      range: null,
      transactions: paidBy,
    };
  };

  const expected = {
    scheduleId: schedule.id,
    flow: getFlowOf(latest?.amount),
    transactions: [],
    ...getExpectedAmount(schedule),
  };

  return [
    ...dates.flatMap((date): ScheduleOccurrence[] => {
      const paidBy = byDate.get(date);
      if (paidBy) {
        return [getPaid(date, paidBy)];
      }
      if (schedule.completed) {
        return [];
      }
      if (next_date == null || date < next_date) {
        return [{ ...expected, date, state: 'unmatched' }];
      }
      const state =
        date < today ? 'overdue' : date === today ? 'due' : 'upcoming';
      return [{ ...expected, date, state }];
    }),
    ...others.map(payment => getPaid(payment.date, [payment])),
  ];
}

/** What a schedule expects each time, before anything is paid. */
export function getExpectedAmount({
  _amount,
  _amountOp,
}: Pick<MonthSchedule, '_amount' | '_amountOp'>) {
  if (_amount == null) {
    return { amount: null, isAbout: false, range: null };
  }
  const isRange = typeof _amount === 'object';
  return {
    amount: getScheduledAmount(_amount),
    isAbout: isRange || _amountOp === 'isapprox',
    range: isRange
      ? {
          low: Math.min(_amount.num1, _amount.num2),
          high: Math.max(_amount.num1, _amount.num2),
        }
      : null,
  };
}

type Expanded = { start: string; end: string; dates: string[] };

/**
 * Dates worked out so far, as every month shown needs the whole history. By what
 * the recurrence says, as each change reads the schedules anew.
 */
const expandedDates = new Map<string, Expanded>();
const MOST_EXPANDED = 1000;

function expandDates(date: RecurConfig | string, start: string, end: string) {
  if (typeof date === 'string') {
    return getScheduleDates(date, { start, end });
  }
  const config = date.skipWeekend
    ? { ...date, weekendSolveMode: date.weekendSolveMode ?? 'after' }
    : date;
  const key = JSON.stringify(config);
  const known = expandedDates.get(key);
  const expanded: Expanded = known
    ? {
        start: start < known.start ? start : known.start,
        end: end > known.end ? end : known.end,
        dates: [
          ...(start < known.start
            ? getScheduleDates(config, {
                start,
                end: monthUtils.subDays(known.start, 1),
              })
            : []),
          ...known.dates,
          ...(end > known.end
            ? getScheduleDates(config, {
                start: monthUtils.addDays(known.end, 1),
                end,
              })
            : []),
        ],
      }
    : { start, end, dates: getScheduleDates(config, { start, end }) };
  if (expandedDates.size >= MOST_EXPANDED) {
    expandedDates.clear();
  }
  expandedDates.set(key, expanded);
  return expanded.dates.filter(day => day >= start && day <= end);
}

function getDates(
  { _date, next_date }: MonthSchedule,
  start: string,
  end: string,
): string[] {
  const dates = _date == null ? [] : expandDates(_date, start, end);
  return next_date != null && !dates.includes(next_date)
    ? [...dates, next_date].sort()
    : dates;
}

/**
 * The linked transactions that are payments, each once. A split is counted
 * whole, so its parts are not payments of their own. A transfer links both of
 * its sides, and only the one the schedule is about is the payment.
 */
function getPayments(
  schedule: MonthSchedule,
  transactions: readonly ScheduleTransaction[],
): ScheduleTransaction[] {
  const byId = new Map(
    transactions.map(transaction => [transaction.id, transaction]),
  );
  const isPart = ({ parent_id }: ScheduleTransaction) =>
    parent_id != null && byId.has(parent_id);

  return transactions.filter(transaction => {
    if (isPart(transaction)) {
      return false;
    }
    const other =
      transaction.transfer_id != null && byId.get(transaction.transfer_id);
    return (
      !other || (!isPart(other) && isOwnSide(schedule, transaction, other))
    );
  });
}

/** The side on the schedule's account, or else the one going its way. */
function isOwnSide(
  { _account, _amount }: MonthSchedule,
  side: ScheduleTransaction,
  other: ScheduleTransaction,
) {
  if ((side.account === _account) !== (other.account === _account)) {
    return side.account === _account;
  }
  if (side.amount === other.amount) {
    return side.id < other.id;
  }
  const isIncoming = _amount != null && getScheduledAmount(_amount) > 0;
  return side.amount > other.amount === isIncoming;
}
