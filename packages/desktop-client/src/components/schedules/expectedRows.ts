import * as monthUtils from '@actual-app/core/shared/months';
import { getNormalisedString } from '@actual-app/core/shared/normalisation';
import { getScheduleKind } from '@actual-app/core/shared/schedule-kind';
import type {
  ResolvedScheduleKind,
  ScheduleAccounts,
  ScheduleKind,
} from '@actual-app/core/shared/schedule-kind';
import {
  getExpectedAmount,
  getNextExpected,
  getScheduleMonth,
  sumOccurrences,
} from '@actual-app/core/shared/schedule-month';
import type {
  MonthTotal,
  ScheduleFlow,
  ScheduleMonth,
  ScheduleOccurrence,
  ScheduleTransaction,
} from '@actual-app/core/shared/schedule-month';
import type { ScheduleEntity } from '@actual-app/core/types/models';

/** How far ahead counts as due soon. */
const SOON_DAYS = 7;

/** What the list is divided into, in order. */
export const ROW_GROUPS = [
  'now',
  'soon',
  'later',
  'after',
  'paid',
  'unmatched',
] as const;
export type RowGroup = (typeof ROW_GROUPS)[number];

export type ExpectedRow = {
  key: string;
  schedule: ScheduleEntity;
  /** Null when neither the schedule nor its payee has a name. */
  name: string | null;
  /** Only when the name does not already say it. */
  payeeName: string | null;
  accountName: string | null;
  kind: ResolvedScheduleKind | null;
  group: RowGroup;
  /** Null when the schedule has no date ahead of it. */
  date: string | null;
  /** The dates the row stands for: several when more than one is overdue. */
  occurrences: ScheduleOccurrence[];
  flow: ScheduleFlow;
  amount: number | null;
  isAbout: boolean;
  range: { low: number; high: number } | null;
  /** The date the app posts or skips next. */
  isNext: boolean;
};

export type CompletedRow = Pick<
  ExpectedRow,
  'key' | 'schedule' | 'name' | 'payeeName' | 'accountName' | 'kind'
>;

export type ExpectedPayments = {
  figures: ScheduleMonth;
  rows: ExpectedRow[];
  completed: CompletedRow[];
};

/** The schedules and what their rows are named with. */
export type ScheduleSource = {
  schedules: readonly ScheduleEntity[];
  /** Every transaction linked to one. */
  transactions: readonly ScheduleTransaction[];
  accounts: ScheduleAccounts;
  accountNames: ReadonlyMap<string, string>;
  payeeNames: ReadonlyMap<string, string>;
};

type ExpectedPaymentsInput = ScheduleSource & {
  today: string;
};

/**
 * This month's expected payments as rows. A schedule with nothing left this
 * month shows its next date, so every schedule still running is in the list.
 */
export function buildExpectedPayments({
  schedules,
  transactions,
  accounts,
  accountNames,
  payeeNames,
  today,
}: ExpectedPaymentsInput): ExpectedPayments {
  const month = monthUtils.monthFromDate(today);
  const lastDay = monthUtils.lastDayOfMonth(month);
  const soonEnd = monthUtils.addDays(today, SOON_DAYS);
  const figuresFor = (month: string) =>
    getScheduleMonth({ schedules, transactions, accounts, month, today });

  const figures = figuresFor(month);
  // Near the end of a month, the next seven days reach into the one after.
  const spill =
    soonEnd > lastDay
      ? figuresFor(monthUtils.addMonths(month, 1)).occurrences.filter(
          ({ date, state }) => state === 'upcoming' && date <= soonEnd,
        )
      : [];

  const bySchedule = new Map<string, ScheduleOccurrence[]>();
  for (const occurrence of [...figures.occurrences, ...spill]) {
    const others = bySchedule.get(occurrence.scheduleId) ?? [];
    bySchedule.set(occurrence.scheduleId, [...others, occurrence]);
  }

  const rows = schedules.flatMap((schedule): ExpectedRow[] => {
    const about = describe(schedule, { accounts, accountNames, payeeNames });
    const row = (group: RowGroup, rowOccurrences: ScheduleOccurrence[]) =>
      toRow(about, group, rowOccurrences);

    const occurrences = bySchedule.get(schedule.id) ?? [];
    const overdue = occurrences.filter(({ state }) => state === 'overdue');
    const shown = [
      ...(overdue.length > 0 ? [row('now', overdue)] : []),
      ...occurrences
        .filter(({ state }) => state !== 'overdue')
        .map(occurrence => row(getGroup(occurrence, soonEnd), [occurrence])),
    ];

    const isWaiting = shown.some(
      ({ group }) => group !== 'paid' && group !== 'unmatched',
    );
    if (schedule.completed || isWaiting) {
      return shown;
    }
    const next = getNextExpected({
      schedule,
      transactions: transactions.filter(
        transaction => transaction.schedule === schedule.id,
      ),
      accounts,
      after: lastDay,
    });
    if (next) {
      return [...shown, row('after', [next])];
    }
    // A single payment, made: nothing is left to list.
    if (shown.some(({ group }) => group === 'paid')) {
      return shown;
    }
    const expected = getExpectedAmount(schedule);
    return [
      ...shown,
      {
        ...about,
        ...expected,
        group: 'after',
        date: null,
        occurrences: [],
        flow:
          expected.amount != null && expected.amount > 0 ? 'income' : 'payment',
        isNext: false,
      },
    ];
  });

  return {
    figures,
    rows: rows.sort(byDate),
    completed: schedules
      .filter(schedule => schedule.completed)
      .map(schedule =>
        describe(schedule, { accounts, accountNames, payeeNames }),
      ),
  };
}

/** Every date of one month, each in a row of its own. */
export function buildCalendarMonth({
  schedules,
  transactions,
  accounts,
  accountNames,
  payeeNames,
  month,
  today,
}: ExpectedPaymentsInput & { month: string }): {
  figures: ScheduleMonth;
  rows: ExpectedRow[];
} {
  const soonEnd = monthUtils.addDays(today, SOON_DAYS);
  const figures = getScheduleMonth({
    schedules,
    transactions,
    accounts,
    month,
    today,
  });
  const abouts = new Map(
    schedules.map(schedule => [
      schedule.id,
      describe(schedule, { accounts, accountNames, payeeNames }),
    ]),
  );
  return {
    figures,
    rows: figures.occurrences.flatMap(occurrence => {
      const about = abouts.get(occurrence.scheduleId);
      return about
        ? [toRow(about, getGroup(occurrence, soonEnd), [occurrence])]
        : [];
    }),
  };
}

function getGroup(
  { date, state }: ScheduleOccurrence,
  soonEnd: string,
): RowGroup {
  switch (state) {
    case 'overdue':
    case 'due':
      return 'now';
    case 'upcoming':
      return date <= soonEnd ? 'soon' : 'later';
    default:
      return state;
  }
}

function toRow(
  about: CompletedRow,
  group: RowGroup,
  occurrences: ScheduleOccurrence[],
): ExpectedRow {
  const [first] = occurrences;
  const total = sumOccurrences(occurrences);
  return {
    ...about,
    // Two payments on one day are told apart by what was paid.
    key: [about.schedule.id, group, first.date, first.transactions[0]?.id].join(
      '/',
    ),
    group,
    date: first.date,
    occurrences,
    flow: first.flow,
    amount: total.unknownCount > 0 ? null : total.amount,
    isAbout: total.isAbout,
    range: occurrences.length === 1 ? first.range : null,
    isNext:
      first.date === about.schedule.next_date &&
      (first.state === 'overdue' ||
        first.state === 'due' ||
        first.state === 'upcoming'),
  };
}

/** Dates in order; a schedule without one comes last. */
function byDate(a: ExpectedRow, b: ExpectedRow) {
  return (a.date ?? '9999').localeCompare(b.date ?? '9999');
}

function describe(
  schedule: ScheduleEntity,
  {
    accounts,
    accountNames,
    payeeNames,
  }: Omit<ScheduleSource, 'schedules' | 'transactions'>,
): CompletedRow {
  const payeeName = payeeNames.get(schedule._payee) ?? null;
  const name = schedule.name || payeeName;
  return {
    key: schedule.id,
    schedule,
    name,
    payeeName: payeeName === name ? null : payeeName,
    accountName: accountNames.get(schedule._account) ?? null,
    kind: getScheduleKind(schedule, accounts),
  };
}

/** Payments and income apart; moving money between accounts is neither. */
export function getGroupTotals(rows: readonly ExpectedRow[]): {
  payments: MonthTotal;
  income: MonthTotal;
} {
  const total = (flow: ScheduleFlow) =>
    sumOccurrences(
      rows.filter(row => row.flow === flow).flatMap(row => row.occurrences),
    );
  return { payments: total('payment'), income: total('income') };
}

export type StateFilter =
  | 'overdue'
  | 'soon'
  | 'upcoming'
  | 'paid'
  | 'unmatched';

export type ScheduleFilters = {
  /** `none` is a schedule nobody has given a kind. */
  kind: ScheduleKind | 'none' | null;
  state: StateFilter | null;
  accountId: string | null;
  search: string;
};

export const NO_FILTERS: ScheduleFilters = {
  kind: null,
  state: null,
  accountId: null,
  search: '',
};

export function getRowState(row: ExpectedRow): StateFilter {
  switch (row.group) {
    case 'now':
      return row.occurrences.some(({ state }) => state === 'overdue')
        ? 'overdue'
        : 'soon';
    case 'later':
    case 'after':
      return 'upcoming';
    default:
      return row.group;
  }
}

/** `texts` is everything the row says, for the search to look in. */
export function matchesFilters(
  row: CompletedRow | ExpectedRow,
  filters: ScheduleFilters,
  texts: ReadonlyArray<string | null>,
): boolean {
  const search = getNormalisedString(filters.search.trim());
  const state = 'group' in row ? getRowState(row) : null;
  return (
    (filters.kind == null || (row.kind?.kind ?? 'none') === filters.kind) &&
    (filters.state == null || state === filters.state) &&
    (filters.accountId == null ||
      row.schedule._account === filters.accountId) &&
    (search === '' ||
      texts.some(
        text => text != null && getNormalisedString(text).includes(search),
      ))
  );
}
