import { getScheduleDates } from '#server/schedules/occurrences';
import type { RecurConfig, ScheduleEntity } from '#types/models';

import * as monthUtils from './months';
import { getScheduleKind } from './schedule-kind';
import type { ScheduleAccounts } from './schedule-kind';
import {
  getScheduledAmount,
  getScheduleOccurrenceMatchStartDate,
} from './schedules';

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

/** A transaction linked to a schedule. Parents of splits only, not the parts. */
export type ScheduleTransaction = {
  id: string;
  schedule: ScheduleEntity['id'];
  account: string;
  date: string;
  amount: number;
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
};

export type MonthSchedule = Pick<
  ScheduleEntity,
  | 'id'
  | 'completed'
  | 'kind'
  | 'posts_transaction'
  | '_amountOp'
  | '_conditions'
> & {
  next_date: string | null;
  _account: string | null;
  _payee: string | null;
  _amount: ScheduleEntity['_amount'] | null;
  _date: RecurConfig | string | null;
};

type ScheduleMonthOptions = {
  schedules: readonly MonthSchedule[];
  /** Linked transactions from `getScheduleMonthStart` on. */
  transactions: readonly ScheduleTransaction[];
  accounts: ScheduleAccounts;
  /** `YYYY-MM` */
  month: string;
  today: string;
};

const AFTER_EVERY_DATE = '9999-12-31';

const DAYS_IN_PERIOD = { daily: 1, weekly: 7, monthly: 31, yearly: 366 };

/**
 * The first day whose linked transactions can matter to the month. A payment
 * belongs to the latest due date it could be for, so each schedule needs its
 * last due dates before the month too, however far apart they are.
 */
export function getScheduleMonthStart(
  schedules: readonly MonthSchedule[],
  month: string,
): string {
  return schedules.reduce((earliest, schedule) => {
    const start = getStart(schedule, month);
    return start < earliest ? start : earliest;
  }, monthUtils.firstDayOfMonth(month));
}

function getPeriodDays({ _date }: MonthSchedule) {
  return _date != null && typeof _date === 'object'
    ? DAYS_IN_PERIOD[_date.frequency] * (_date.interval ?? 1)
    : DAYS_IN_PERIOD.monthly;
}

function getStart(schedule: MonthSchedule, month: string) {
  const { next_date } = schedule;
  const first = monthUtils.firstDayOfMonth(month);
  const start = monthUtils.subDays(
    first,
    Math.max(62, getPeriodDays(schedule) * 2),
  );
  return next_date != null && next_date < start ? next_date : start;
}

/**
 * Every scheduled payment of a month, what became of it, and the totals.
 *
 * What counts as paid follows the app's own rule for moving a schedule on
 * (`getScheduleOccurrenceMatchStartDate`), so a date still waiting here is the
 * one the app is waiting on.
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
  const bySchedule = new Map<string, ScheduleTransaction[]>();
  for (const transaction of transactions) {
    const others = bySchedule.get(transaction.schedule) ?? [];
    bySchedule.set(transaction.schedule, [...others, transaction]);
  }

  // The current month takes on what was still owed when it began, and keeps it
  // once paid, so paying a late bill moves it from left to paid.
  const isInMonth = ({ date, state, transactions }: ScheduleOccurrence) => {
    if (date >= first || !isCurrentMonth) {
      return date >= first && date <= last;
    }
    return (
      state === 'overdue' ||
      (state === 'paid' && transactions.some(paid => paid.date >= first))
    );
  };

  const occurrences = schedules
    .flatMap(schedule =>
      getOccurrences({
        schedule,
        transactions: bySchedule.get(schedule.id) ?? [],
        flow: getFlow(schedule, accounts),
        isBetweenAccounts: staysInOwnAccounts(schedule, accounts),
        start: getStart(schedule, month),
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
  /** The schedule's own linked transactions. */
  transactions: readonly ScheduleTransaction[];
  accounts: ScheduleAccounts;
  after: string;
}): ScheduleOccurrence | null {
  if (schedule.completed || schedule.next_date == null) {
    return null;
  }
  const dates = getDates(
    schedule,
    monthUtils.addDays(after, 1),
    monthUtils.addDays(after, Math.max(62, getPeriodDays(schedule) * 2)),
  );
  const waitingFrom = getFirstUnpaidDate(
    schedule,
    dates,
    getOwnSide(schedule, transactions, staysInOwnAccounts(schedule, accounts)),
  );
  const date =
    waitingFrom > after ? waitingFrom : dates.find(next => next > after);
  if (date == null || date === AFTER_EVERY_DATE) {
    return null;
  }
  return {
    scheduleId: schedule.id,
    date,
    state: 'upcoming',
    flow: getFlow(schedule, accounts),
    transactions: [],
    ...getExpectedAmount(schedule),
  };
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

function staysInOwnAccounts(
  { _payee }: MonthSchedule,
  { transferAccounts }: ScheduleAccounts,
) {
  return _payee != null && transferAccounts.has(_payee);
}

function getOccurrences({
  schedule,
  transactions,
  flow,
  isBetweenAccounts,
  start,
  end,
  today,
}: {
  schedule: MonthSchedule;
  transactions: readonly ScheduleTransaction[];
  flow: ScheduleFlow;
  isBetweenAccounts: boolean;
  start: string;
  end: string;
  today: string;
}): ScheduleOccurrence[] {
  const dates = getDates(schedule, start, end);
  const own = getOwnSide(schedule, transactions, isBetweenAccounts);
  const waitingFrom = getFirstUnpaidDate(schedule, dates, own);
  const settled = dates.filter(date => date < waitingFrom);
  const { byDate, others } = assign(schedule, settled, own);

  const expected = {
    scheduleId: schedule.id,
    flow,
    transactions: [],
    ...getExpectedAmount(schedule),
  };

  return [
    ...dates.flatMap((date): ScheduleOccurrence[] => {
      const paidBy = byDate.get(date);
      if (paidBy) {
        return [getPaid(schedule, flow, date, paidBy)];
      }
      if (schedule.completed) {
        return [];
      }
      if (date < waitingFrom) {
        return [{ ...expected, date, state: 'unmatched' }];
      }
      const state =
        date < today ? 'overdue' : date === today ? 'due' : 'upcoming';
      return [{ ...expected, date, state }];
    }),
    ...others.map(transaction =>
      getPaid(schedule, flow, transaction.date, [transaction]),
    ),
  ];
}

function getPaid(
  schedule: MonthSchedule,
  flow: ScheduleFlow,
  date: string,
  transactions: ScheduleTransaction[],
): ScheduleOccurrence {
  return {
    scheduleId: schedule.id,
    date,
    state: 'paid',
    flow,
    amount: transactions.reduce((sum, { amount }) => sum + amount, 0),
    isAbout: false,
    range: null,
    transactions,
  };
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

function getDates(
  { _date, next_date }: MonthSchedule,
  start: string,
  end: string,
): string[] {
  const dates =
    _date == null
      ? []
      : getScheduleDates(
          typeof _date === 'object' && _date.skipWeekend
            ? { ..._date, weekendSolveMode: _date.weekendSolveMode ?? 'after' }
            : _date,
          { start, end },
        );
  const isMissing =
    next_date != null &&
    next_date >= start &&
    next_date <= end &&
    !dates.includes(next_date);
  return isMissing ? [...dates, next_date].sort() : dates;
}

/** A linked transfer links both of its sides; only one of them is the payment. */
function getOwnSide(
  { _account, _amount }: MonthSchedule,
  transactions: readonly ScheduleTransaction[],
  isBetweenAccounts: boolean,
) {
  if (!isBetweenAccounts) {
    return transactions;
  }
  if (_account != null) {
    return transactions.filter(({ account }) => account === _account);
  }
  const isIncoming = _amount != null && getScheduledAmount(_amount) > 0;
  return transactions.filter(({ amount }) => amount > 0 === isIncoming);
}

/**
 * The first date the app is still waiting on. `next_date` moves when the app
 * next runs its schedules, so a payment that has just arrived is not in it yet.
 */
function getFirstUnpaidDate(
  schedule: MonthSchedule,
  dates: string[],
  transactions: readonly ScheduleTransaction[],
): string {
  const { next_date } = schedule;
  if (schedule.completed || next_date == null) {
    return AFTER_EVERY_DATE;
  }

  let waitingFrom = next_date;
  const isPaid = (date: string) => {
    const matchStart = getScheduleOccurrenceMatchStartDate(schedule, date);
    return transactions.some(transaction => transaction.date >= matchStart);
  };
  while (waitingFrom !== AFTER_EVERY_DATE && isPaid(waitingFrom)) {
    const current = waitingFrom;
    waitingFrom = dates.find(date => date > current) ?? AFTER_EVERY_DATE;
  }
  return waitingFrom;
}

/** Gives each payment the latest due date it could be for. */
function assign(
  schedule: MonthSchedule,
  dates: string[],
  transactions: readonly ScheduleTransaction[],
) {
  const byDate = new Map<string, ScheduleTransaction[]>();
  const others: ScheduleTransaction[] = [];

  for (const transaction of transactions) {
    const date = dates
      .filter(
        due =>
          getScheduleOccurrenceMatchStartDate(schedule, due) <=
          transaction.date,
      )
      .at(-1);
    if (date == null) {
      others.push(transaction);
    } else {
      byDate.set(date, [...(byDate.get(date) ?? []), transaction]);
    }
  }

  // Paid further ahead than the app looks: the due date before it then has two
  // payments and this one has none.
  dates.forEach((date, index) => {
    const before = byDate.get(dates[index - 1]);
    if (byDate.has(date) || before == null || before.length < 2) {
      return;
    }
    const latest = before.reduce((a, b) => (b.date > a.date ? b : a));
    const isCloser =
      monthUtils.differenceInCalendarDays(date, latest.date) <
      monthUtils.differenceInCalendarDays(latest.date, dates[index - 1]);
    if (isCloser) {
      byDate.set(
        dates[index - 1],
        before.filter(transaction => transaction !== latest),
      );
      byDate.set(date, [latest]);
    }
  });

  return { byDate, others };
}
