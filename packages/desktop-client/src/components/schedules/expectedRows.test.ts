import * as monthUtils from '@actual-app/core/shared/months';
import type { ScheduleTransaction } from '@actual-app/core/shared/schedule-month';
import type { ScheduleEntity } from '@actual-app/core/types/models';
import { describe, expect, it } from 'vitest';

import {
  buildCalendarMonth,
  buildExpectedPayments,
  getGroupTotals,
  matchesFilters,
  NO_FILTERS,
} from './expectedRows';

// Every name and figure is invented.
function schedule(
  id: string,
  next_date: string | null,
  fields: Partial<ScheduleEntity> = {},
): ScheduleEntity {
  const date = { frequency: 'monthly', start: next_date ?? '2026-01-05' };
  return {
    id,
    name: id,
    rule: `${id}-rule`,
    next_date,
    completed: false,
    posts_transaction: false,
    tombstone: false,
    _payee: 'power-co',
    _account: 'checking',
    _amount: -1000,
    _amountOp: 'is',
    _date: date,
    _conditions: [{ field: 'date', op: 'isapprox', value: date }],
    _actions: [],
    ...fields,
  } as ScheduleEntity;
}

const NAMES = {
  accounts: {
    transferAccounts: new Map([['to-savings', 'savings']]),
    loanAccounts: new Set<string>(),
  },
  accountNames: new Map([['checking', 'Fixture Checking']]),
  payeeNames: new Map([
    ['power-co', 'Fixture Power'],
    ['to-savings', 'Fixture Savings'],
  ]),
};

function build(
  schedules: ScheduleEntity[],
  {
    today = '2026-12-15',
    transactions = [] as ScheduleTransaction[],
    createdDates = {} as Record<string, string>,
  } = {},
) {
  return buildExpectedPayments({
    ...NAMES,
    schedules,
    transactions,
    createdDates,
    today,
  });
}

const groupsOf = (payments: ReturnType<typeof build>) =>
  payments.rows.map(({ schedule, group, date }) =>
    [schedule.id, group, date].join(' '),
  );

const payment = (
  date: string,
  amount = -1000,
  scheduleId = 'a',
): ScheduleTransaction => ({
  id: `${scheduleId}-${date}`,
  schedule: scheduleId,
  account: 'checking',
  date,
  amount,
});

describe('where a schedule is listed', () => {
  it('goes by its date, up to seven days ahead being soon', () => {
    expect(
      groupsOf(
        build([
          schedule('later', '2026-12-23'),
          schedule('soon', '2026-12-22'),
          schedule('today', '2026-12-15'),
          schedule('late', '2026-12-12'),
          schedule('next', '2027-03-03'),
        ]),
      ),
    ).toEqual([
      'late now 2026-12-12',
      'today now 2026-12-15',
      'soon soon 2026-12-22',
      'later later 2026-12-23',
      'next after 2027-03-03',
    ]);
  });

  it('reaches into next month for the next seven days', () => {
    const weekly = {
      _date: { frequency: 'weekly', start: '2026-12-30' },
      _conditions: [],
    } satisfies Partial<ScheduleEntity>;
    expect(
      groupsOf(
        build([schedule('a', '2026-12-30', weekly)], { today: '2026-12-30' }),
      ),
    ).toEqual(['a now 2026-12-30', 'a soon 2027-01-06']);
  });

  it('is under paid, with its next date, once this month is paid', () => {
    const { rows } = build([schedule('a', '2026-12-12')], {
      transactions: [payment('2026-12-12', -950)],
    });
    expect(
      rows.map(({ group, date, amount, isNext }) => [
        group,
        date,
        amount,
        isNext,
      ]),
    ).toEqual([
      ['paid', '2026-12-12', -950, false],
      ['after', '2027-01-12', -1000, true],
    ]);
  });

  it('still lists a schedule with no date, and keeps completed ones apart', () => {
    const payments = build([
      schedule('dateless', null, { _date: undefined }),
      schedule('over', '2026-12-20', { completed: true }),
    ]);
    expect(groupsOf(payments)).toEqual(['dateless after ']);
    expect(payments.completed.map(({ key }) => key)).toEqual(['over']);
  });
});

it('gathers every overdue date of a schedule in one row that can be posted', () => {
  const { rows, figures } = build([schedule('a', '2026-10-05')]);
  const [row] = rows;
  expect(row).toMatchObject({
    group: 'now',
    date: '2026-10-05',
    amount: -3000,
    isNext: true,
  });
  expect(row.occurrences).toHaveLength(3);
  expect(figures.overdue.amount).toBe(-3000);
});

it('names a schedule after its payee, and says the payee only when it differs', () => {
  const { rows } = build([
    schedule('a', '2026-12-20', { name: undefined }),
    schedule('b', '2026-12-21', { name: 'Electricity' }),
  ]);
  expect(rows.map(({ name, payeeName }) => [name, payeeName])).toEqual([
    ['Fixture Power', null],
    ['Electricity', 'Fixture Power'],
  ]);
});

it('adds payments and income apart, and leaves transfers out', () => {
  const { rows } = build([
    schedule('bill', '2026-12-20', { _amountOp: 'isapprox' }),
    schedule('pay', '2026-12-20', { _amount: 5000 }),
    schedule('move', '2026-12-20', { _payee: 'to-savings', _amount: -700 }),
  ]);
  expect(getGroupTotals(rows)).toMatchObject({
    payments: { amount: -1000, count: 1, isAbout: true },
    income: { amount: 5000, count: 1, isAbout: false },
  });
});

describe('a month on the calendar', () => {
  const monthOf = (month: string, transactions: ScheduleTransaction[] = []) =>
    buildCalendarMonth({
      ...NAMES,
      schedules: [schedule('a', '2026-11-12')],
      createdDates: {},
      transactions,
      month,
      today: '2026-12-15',
    });

  it('has each overdue date on its own day, and only the first can be posted', () => {
    expect(
      monthOf('2026-11').map(({ date, isNext }) => [date, isNext]),
    ).toEqual([['2026-11-12', true]]);
    expect(
      monthOf('2026-12').map(({ date, isNext, group }) => [
        date,
        isNext,
        group,
      ]),
    ).toEqual([
      ['2026-11-12', true, 'now'],
      ['2026-12-12', false, 'now'],
    ]);
    expect(monthOf('2027-02').map(({ date, group }) => [date, group])).toEqual([
      ['2027-02-12', 'later'],
    ]);
  });

  it('keeps two payments made on one day apart', () => {
    const rows = monthOf('2026-09', [
      { ...payment('2026-09-20', -400), id: 'first' },
      { ...payment('2026-09-20', -600), id: 'second' },
    ]);
    const keys = rows.map(({ key }) => key);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(2);
    expect(rows.reduce((sum, { amount }) => sum + (amount ?? 0), 0)).toBe(
      -1000,
    );
  });
});

describe('the one date that can be posted or skipped', () => {
  const owedBy = (payments: ReturnType<typeof build>) =>
    payments.rows.map(({ date, isNext, owed }) => [date, isNext, owed?.date]);

  it('is the next one, once the one the app waits on is paid', () => {
    // December was posted; the app still waits on it until its daily run.
    expect(
      owedBy(
        build([schedule('a', '2026-12-10')], {
          transactions: [payment('2026-12-10')],
        }),
      ),
    ).toEqual([
      ['2026-12-10', false, '2027-01-10'],
      ['2027-01-10', true, '2027-01-10'],
    ]);
  });

  it('is the oldest one still owed', () => {
    const { rows } = build([schedule('a', '2026-10-10')], {
      today: '2026-12-01',
      transactions: [payment('2026-10-10')],
    });
    expect(
      rows
        .filter(({ group }) => group !== 'earlier')
        .map(({ date, isNext }) => [date, isNext]),
    ).toEqual([
      ['2026-11-10', true],
      ['2026-12-10', false],
    ]);
  });

  it.each([
    // Too far ahead for a payment today to be for it.
    ['2027-03-05', { canPost: true, canPostToday: false, canSkip: true }],
    ['2026-12-17', { canPost: true, canPostToday: true, canSkip: true }],
  ])('can be paid today only when that would be for it (%s)', (date, can) => {
    expect(build([schedule('a', date)]).rows[0].owed).toEqual({ date, ...can });
  });

  it('cannot be skipped when it is the last', () => {
    const { rows } = build([
      schedule('once', '2026-12-20', { _date: '2026-12-20' }),
    ]);
    expect(rows[0].owed).toMatchObject({ date: '2026-12-20', canSkip: false });
  });
});

it('lists earlier dates the app moved past, for a year back', () => {
  // October and November were owed, and one payment came on December 3. Then
  // the daily run moved on to the first date from today.
  const { rows, figures } = build(
    [
      schedule('a', '2027-01-10', {
        _date: { frequency: 'monthly', start: '2026-10-10' },
      }),
      schedule('old', '2026-12-20', {
        _date: { frequency: 'monthly', start: '2024-01-20' },
      }),
    ],
    {
      transactions: [payment('2026-12-03')],
      createdDates: { a: '2026-10-01', old: '2024-01-20' },
    },
  );
  const earlier = rows.filter(({ group }) => group === 'earlier');
  expect(
    earlier.filter(row => row.schedule.id === 'a').map(({ date }) => date),
  ).toEqual(['2026-10-10', '2026-11-10']);
  expect(
    earlier.filter(row => row.schedule.id === 'old').map(({ date }) => date),
  ).toEqual(
    Array.from({ length: 12 }, (_, index) =>
      monthUtils.addMonths('2025-12', index).concat('-20'),
    ),
  );
  // They are said, not added up.
  expect(figures.left).toMatchObject({ amount: -1000, count: 1 });
});

it('lists no earlier dates from before a schedule was made', () => {
  // Made today, with a start two years back.
  const made = schedule('a', '2026-12-20', {
    _date: { frequency: 'monthly', start: '2024-12-20' },
  });
  const earlier = (options: Parameters<typeof build>[1]) =>
    build([made], options)
      .rows.filter(({ group }) => group === 'earlier')
      .map(({ date }) => date);

  expect(earlier({ createdDates: { a: '2026-12-15' } })).toEqual([]);
  // Not known when it was made: from the first date paid, if any was.
  expect(earlier({})).toEqual([]);
  expect(earlier({ transactions: [payment('2026-09-20')] })).toEqual([
    '2026-10-20',
    '2026-11-20',
  ]);
  // Known, and older payments were linked to it: still from that day.
  expect(
    earlier({
      transactions: [payment('2026-02-20')],
      createdDates: { a: '2026-11-01' },
    }),
  ).toEqual(['2026-11-20']);
});

it('still has a next date when payments were made months ahead', () => {
  const { rows } = build([schedule('a', '2026-12-10')], {
    transactions: [12, 1, 2, 3, 4].map(month =>
      payment(
        `${month === 12 ? 2026 : 2027}-${String(month).padStart(2, '0')}-10`,
      ),
    ),
  });
  expect(rows.at(-1)).toMatchObject({ group: 'after', date: '2027-05-10' });
});

it('keeps a schedule with no dates left apart from what is due next', () => {
  const over = schedule('a', '2026-11-05', {
    _date: {
      frequency: 'monthly',
      start: '2026-10-05',
      endMode: 'after_n_occurrences',
      endOccurrences: 2,
    },
  });
  const { rows, completed } = build([over], {
    transactions: [payment('2026-10-05'), payment('2026-11-05')],
  });
  expect(rows).toEqual([]);
  expect(completed.map(({ key }) => key)).toEqual(['a']);
});

describe('filters', () => {
  const { rows, completed } = build([
    schedule('late', '2026-12-12', { kind: 'bill' }),
    schedule('today', '2026-12-15', { _account: 'card' }),
    schedule('over', '2026-12-20', { completed: true }),
  ]);
  const found = (filters: Partial<typeof NO_FILTERS>) =>
    [...rows, ...completed]
      .filter(row =>
        matchesFilters(row, { ...NO_FILTERS, ...filters }, [
          row.name,
          row.payeeName,
        ]),
      )
      .map(row => row.schedule.id);

  it.each<[string, Partial<typeof NO_FILTERS>, string[]]>([
    ['nothing chosen', {}, ['late', 'today', 'over']],
    ['a kind', { kind: 'bill' }, ['late']],
    ['no kind set', { kind: 'none' }, ['today', 'over']],
    ['overdue', { state: 'overdue' }, ['late']],
    ['due soon, today included', { state: 'soon' }, ['today']],
    ['an account', { accountId: 'card' }, ['today']],
    ['words, whatever their case and accents', { search: ' LÁTE ' }, ['late']],
    ['two at once', { kind: 'bill', state: 'soon' }, []],
  ])('keep what matches %s', (_, filters, expected) => {
    expect(found(filters)).toEqual(expected);
  });
});
