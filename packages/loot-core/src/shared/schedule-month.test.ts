import { describe, expect, it } from 'vitest';

import type { RecurConfig } from '#types/models';

import * as monthUtils from './months';
import { getNextExpected, getScheduleMonth } from './schedule-month';
import type { MonthSchedule, ScheduleTransaction } from './schedule-month';

const TODAY = '2026-12-15';

const ACCOUNTS = {
  transferAccounts: new Map([
    ['to-savings', 'savings'],
    ['to-loan', 'car-loan'],
  ]),
  loanAccounts: new Set(['car-loan']),
};

function bill(
  date: RecurConfig | string,
  next_date: string | null,
  other: Partial<MonthSchedule> = {},
): MonthSchedule {
  return {
    id: 'bill',
    completed: false,
    posts_transaction: false,
    next_date,
    _account: 'checking',
    _payee: 'landlord',
    _amount: -1000,
    _amountOp: 'is',
    _date: date,
    ...other,
  } as MonthSchedule;
}

function paid(
  date: string,
  amount = -1000,
  other: Partial<ScheduleTransaction> = {},
): ScheduleTransaction {
  return {
    id: `${date}/${amount}`,
    schedule: 'bill',
    account: 'checking',
    date,
    amount,
    ...other,
  };
}

function monthOf(
  schedules: MonthSchedule[],
  transactions: ScheduleTransaction[] = [],
  { month = '2026-12', today = TODAY } = {},
) {
  return getScheduleMonth({
    schedules,
    transactions,
    accounts: ACCOUNTS,
    month,
    today,
  });
}

const states = (month: ReturnType<typeof monthOf>) =>
  month.occurrences.map(({ date, state }) => `${date} ${state}`);

const monthly = (start: string): RecurConfig => ({
  frequency: 'monthly',
  start,
});

describe('the dates of a month', () => {
  it.each<[string, RecurConfig, string, string, string[]]>([
    [
      'moves a weekend date to the Monday after',
      {
        ...monthly('2026-01-19'),
        skipWeekend: true,
        weekendSolveMode: 'after',
      },
      '2026-12-21',
      '2026-12',
      ['2026-12-21 upcoming'],
    ],
    [
      'moves a weekend date to the Friday before, into the month before',
      {
        ...monthly('2026-01-01'),
        skipWeekend: true,
        weekendSolveMode: 'before',
      },
      '2027-01-01',
      '2027-04',
      ['2027-04-01 upcoming', '2027-04-30 upcoming'],
    ],
    [
      'finds the last day of a short month',
      { ...monthly('2026-01-31'), patterns: [{ type: 'day', value: -1 }] },
      '2026-12-31',
      '2027-02',
      ['2027-02-28 upcoming'],
    ],
    [
      'lists every two weeks, three times in a month that has room',
      { frequency: 'weekly', interval: 2, start: '2026-12-04' },
      '2026-12-18',
      '2027-01',
      ['2027-01-01 upcoming', '2027-01-15 upcoming', '2027-01-29 upcoming'],
    ],
    [
      'lists a yearly one in its month',
      { frequency: 'yearly', start: '2020-03-03' },
      '2027-03-03',
      '2027-03',
      ['2027-03-03 upcoming'],
    ],
    [
      'leaves a yearly one out of the other months',
      { frequency: 'yearly', start: '2020-03-03' },
      '2027-03-03',
      '2027-02',
      [],
    ],
    [
      'stops at the last of a limited number',
      {
        ...monthly('2026-11-20'),
        endMode: 'after_n_occurrences',
        endOccurrences: 2,
      },
      '2026-12-20',
      '2027-01',
      [],
    ],
  ])('%s', (_name, date, next, month, expected) => {
    expect(states(monthOf([bill(date, next)], [], { month }))).toEqual(
      expected,
    );
  });

  it('shows one payment due today, whatever else is due', () => {
    const month = monthOf([
      bill('2026-12-15', '2026-12-15', { id: 'once' }),
      bill(monthly('2026-01-18'), '2026-12-18', { id: 'later' }),
    ]);
    expect(states(month)).toEqual(['2026-12-15 due', '2026-12-18 upcoming']);
    expect(month.left).toMatchObject({ amount: -2000, count: 2 });
    expect(month.overdue.count).toBe(0);
  });
});

describe('what became of each date', () => {
  it('takes a payment up to two days early, and late ones however late', () => {
    const early = monthOf(
      [bill(monthly('2026-01-18'), '2026-12-18')],
      [paid('2026-12-16')],
      { today: '2026-12-16' },
    );
    expect(states(early)).toEqual(['2026-12-18 paid']);

    const late = monthOf(
      [bill(monthly('2026-01-01'), '2026-12-01')],
      [paid('2026-12-14', -950)],
    );
    expect(states(late)).toEqual(['2026-12-01 paid']);
    expect(late.paid).toMatchObject({ amount: -950, count: 1 });
    expect(late.left.count).toBe(0);
  });

  it('keeps the next date open when the payment only covered a late one', () => {
    const weekly: RecurConfig = { frequency: 'weekly', start: '2026-12-01' };
    const month = monthOf([bill(weekly, '2026-12-08')], [paid('2026-12-05')]);
    expect(states(month)).toEqual([
      '2026-12-01 paid',
      '2026-12-08 overdue',
      '2026-12-15 due',
      '2026-12-22 upcoming',
      '2026-12-29 upcoming',
    ]);
  });

  it('gives a payment made well ahead to the date it was nearest', () => {
    const month = monthOf(
      [bill(monthly('2026-01-10'), '2027-01-10')],
      [paid('2026-11-10'), paid('2026-12-04', -1100)],
    );
    expect(states(month)).toEqual(['2026-12-10 paid']);
    expect(month.paid.amount).toBe(-1100);
  });

  it('takes each day for itself when the schedule is daily', () => {
    const daily: RecurConfig = { frequency: 'daily', start: '2026-12-14' };
    const month = monthOf([bill(daily, '2026-12-15')], [paid('2026-12-14')]);
    expect(states(month).slice(0, 2)).toEqual([
      '2026-12-14 paid',
      '2026-12-15 due',
    ]);
  });

  it('does not say whether a date without a payment was skipped or missed', () => {
    const month = monthOf([bill(monthly('2026-01-10'), '2027-01-10')]);
    expect(states(month)).toEqual(['2026-12-10 unmatched']);
    expect([month.paid.count, month.left.count]).toEqual([0, 0]);
  });

  it('adds up several payments towards one date', () => {
    const month = monthOf(
      [bill(monthly('2026-01-10'), '2027-01-10')],
      [paid('2026-12-10', -400), paid('2026-12-12', -600)],
    );
    expect(month.paid).toMatchObject({ amount: -1000, count: 1 });
    expect(month.occurrences[0].transactions).toHaveLength(2);
  });

  it('keeps a payment from before the first date on its own day', () => {
    const month = monthOf(
      [bill(monthly('2027-01-10'), '2027-01-10')],
      [paid('2026-12-03')],
    );
    expect(states(month)).toEqual(['2026-12-03 paid']);
  });

  it('shows only what was paid on a finished schedule', () => {
    const done = bill(
      { frequency: 'weekly', start: '2026-12-01' },
      '2026-12-15',
      {
        completed: true,
      },
    );
    expect(states(monthOf([done], [paid('2026-12-01')]))).toEqual([
      '2026-12-01 paid',
    ]);
  });
});

describe('late payments from earlier months', () => {
  const late = bill(monthly('2026-01-28'), '2026-10-28');

  it('are owed in the current month only', () => {
    const month = monthOf([late]);
    expect(states(month)).toEqual([
      '2026-10-28 overdue',
      '2026-11-28 overdue',
      '2026-12-28 upcoming',
    ]);
    expect(month.overdue).toMatchObject({ amount: -2000, count: 2 });
    expect(month.left).toMatchObject({ amount: -3000, count: 3 });
    expect(states(monthOf([late], [], { month: '2027-01' }))).toEqual([
      '2027-01-28 upcoming',
    ]);
  });

  it('leave the current month when they are paid, for the month they were due', () => {
    const schedules = [bill(monthly('2026-01-28'), '2026-11-28')];
    const payments = [paid('2026-12-03')];
    expect(states(monthOf(schedules, payments))).toEqual([
      '2026-12-28 upcoming',
    ]);
    expect(monthOf(schedules, payments, { month: '2026-11' }).paid.amount).toBe(
      -1000,
    );
  });

  it('stay owed when one payment comes for two of them', () => {
    const month = monthOf([late], [paid('2026-12-03')]);
    expect(states(month)).toEqual([
      '2026-10-28 overdue',
      '2026-12-28 upcoming',
    ]);
    expect(month.overdue).toMatchObject({ amount: -1000, count: 1 });
  });
});

describe('which date a payment is for', () => {
  it.each<[string, RecurConfig, string, string, string[]]>([
    [
      'monthly',
      monthly('2026-01-10'),
      '2026-11-10',
      '2026-12-10',
      ['2026-12-10 paid'],
    ],
    [
      'weekly',
      { frequency: 'weekly', start: '2026-09-01' },
      '2026-12-01',
      '2026-12-08',
      [
        '2026-12-01 paid',
        '2026-12-08 paid',
        '2026-12-15 due',
        '2026-12-22 upcoming',
        '2026-12-29 upcoming',
      ],
    ],
  ])(
    'is the missed one when the next is paid twice, %s',
    (_name, date, missed, next, expected) => {
      const payments = [
        paid(next, -1000, { id: 'first' }),
        paid(next, -1000, { id: 'second' }),
      ];
      for (const next_date of [missed, next]) {
        const month = monthOf([bill(date, next_date)], payments);
        expect(states(month)).toEqual(expected);
        expect(month.overdue.count).toBe(0);
        expect(
          monthOf([bill(date, next_date)], payments, {
            month: missed.slice(0, 7),
          }).paid.count,
        ).toBe(missed.startsWith('2026-12') ? 2 : 1);
      }
    },
  );

  it('is the oldest one owed, when later ones were paid and the last twice', () => {
    const month = monthOf(
      [bill(monthly('2026-01-10'), '2026-06-10')],
      ['07', '08', '09', '10', '11', '12']
        .map(month => paid(`2026-${month}-10`))
        .concat(paid('2026-12-10', -1000, { id: 'again' })),
    );
    expect(states(month)).toEqual(['2026-12-10 paid']);
    expect([month.paid.count, month.paid.amount]).toEqual([1, -1000]);
  });

  it('stays one date for a payment in parts, though an earlier one is owed', () => {
    const month = monthOf(
      [bill(monthly('2026-01-10'), '2026-11-10')],
      [paid('2026-12-10', -400), paid('2026-12-12', -600)],
    );
    expect(states(month)).toEqual(['2026-11-10 overdue', '2026-12-10 paid']);
  });

  it('is the coming one when the one before was skipped', () => {
    const month = monthOf(
      [bill(monthly('2026-08-20'), '2026-12-20')],
      [
        paid('2026-08-20'),
        paid('2026-09-20'),
        paid('2026-10-20'),
        paid('2026-12-12'),
      ],
    );
    expect(states(month)).toEqual(['2026-12-20 paid']);
    expect(month.left.amount).toBe(0);
  });

  it('is this week when every week is paid days early', () => {
    const weekly: RecurConfig = { frequency: 'weekly', start: '2026-11-18' };
    const month = monthOf(
      [bill(weekly, '2026-12-16')],
      [
        '2026-11-13',
        '2026-11-20',
        '2026-11-27',
        '2026-12-04',
        '2026-12-11',
      ].map(day => paid(day)),
    );
    expect(states(month).slice(0, 3)).toEqual([
      '2026-12-02 paid',
      '2026-12-09 paid',
      '2026-12-16 paid',
    ]);
  });

  const tenth = monthly('2026-01-10');
  const everyMonth = (day: string, months: number[]) =>
    months.map(month => paid(`2026-${String(month).padStart(2, '0')}-${day}`));

  it('does not change with later payments', () => {
    const month = monthOf(
      [bill(tenth, '2027-01-10')],
      everyMonth('10', [6, 7, 8, 9, 10, 11, 12]),
      { month: '2026-08' },
    );
    expect(states(month)).toEqual(['2026-08-10 paid']);
    expect(month.paid).toMatchObject({ amount: -1000, count: 1 });
  });

  it('is the next month when its rent is paid in the last days of this one', () => {
    const rent = [bill(monthly('2026-01-01'), '2027-01-01')];
    const payments = [...everyMonth('01', [11, 12]), paid('2026-12-30')];
    const options = { today: '2026-12-30' };
    expect(monthOf(rent, payments, options).paid.amount).toBe(-1000);
    expect(
      monthOf(rent, payments, { ...options, month: '2027-01' }),
    ).toMatchObject({ paid: { amount: -1000 }, left: { count: 0 } });
  });

  it('is the coming one when it is paid early', () => {
    const month = monthOf(
      [bill(monthly('2026-01-20'), '2026-12-20')],
      [paid('2026-11-20'), paid('2026-12-15')],
    );
    expect(states(month)).toEqual(['2026-12-20 paid']);
    expect(month.paid.amount).toBe(-1000);
    expect(month.left.count).toBe(0);
  });

  it('is the free one when the nearer is already paid', () => {
    // Fifteen days after one date, and fifteen before the other.
    const month = monthOf(
      [bill(monthly('2026-01-20'), '2026-12-20')],
      [paid('2026-11-20'), paid('2026-12-05')],
    );
    expect(states(month)).toEqual(['2026-12-20 paid']);
  });

  it('is the only one of a single payment, however early', () => {
    const month = monthOf(
      [bill('2026-12-20', '2026-12-20')],
      [paid('2026-11-02')],
    );
    expect(states(month)).toEqual(['2026-12-20 paid']);
    expect(month.left.count).toBe(0);
    expect(
      states(
        monthOf([bill('2026-12-20', '2026-12-20')], [paid('2026-11-02')], {
          month: '2026-11',
        }),
      ),
    ).toEqual([]);
  });
});

describe('the totals', () => {
  it('keep income and transfers apart from payments', () => {
    const transfer = bill(monthly('2026-01-14'), '2027-01-14', {
      id: 'saving',
      _payee: 'to-savings',
      _amount: -5000,
    });
    const salary = bill(monthly('2026-01-31'), '2026-12-31', {
      id: 'salary',
      _amount: 300000,
    });
    const month = monthOf(
      [transfer, salary, bill(monthly('2026-01-20'), '2026-12-20')],
      [
        paid('2026-12-14', -5000, {
          id: 'out',
          schedule: 'saving',
          transfer_id: 'in',
        }),
        paid('2026-12-14', 5000, {
          id: 'in',
          schedule: 'saving',
          account: 'savings',
          transfer_id: 'out',
        }),
      ],
    );
    expect(month.occurrences[0]).toMatchObject({
      scheduleId: 'saving',
      flow: 'transfer',
      state: 'paid',
      amount: -5000,
    });
    expect(month.paid.count).toBe(0);
    expect(month.left).toMatchObject({ amount: -1000, count: 1 });
    expect(month.toCome).toMatchObject({ amount: 300000, count: 1 });
  });

  it('count paying off a loan as a payment, once', () => {
    const month = monthOf(
      [bill(monthly('2026-01-05'), '2027-01-05', { _payee: 'to-loan' })],
      [
        paid('2026-12-05', -1000, { id: 'out', transfer_id: 'in' }),
        paid('2026-12-05', 1000, {
          id: 'in',
          account: 'car-loan',
          transfer_id: 'out',
        }),
      ],
    );
    expect(month.paid).toMatchObject({ amount: -1000, count: 1 });
  });

  it('take the leaving side of a transfer that names no account', () => {
    const month = monthOf(
      [
        bill(monthly('2026-01-14'), '2027-01-14', {
          _payee: 'to-savings',
          _account: null,
        }),
      ],
      [
        paid('2026-12-14', 1000, {
          id: 'in',
          account: 'b',
          transfer_id: 'out',
        }),
        paid('2026-12-14', -1000, { id: 'out', transfer_id: 'in' }),
      ],
    );
    expect(month.occurrences.map(({ amount }) => amount)).toEqual([-1000]);
  });

  it('count one side of a transfer, whoever the schedule says it pays', () => {
    const sides = [
      paid('2026-12-10', -1000, { id: 'out', transfer_id: 'in' }),
      paid('2026-12-10', 1000, {
        id: 'in',
        account: 'loan',
        transfer_id: 'out',
      }),
    ];
    for (const _account of ['checking', null]) {
      const month = monthOf(
        [bill(monthly('2026-01-10'), '2027-01-10', { _account })],
        sides,
      );
      expect(month.paid).toMatchObject({ amount: -1000, count: 1 });
      expect(month.occurrences[0].transactions.map(({ id }) => id)).toEqual([
        'out',
      ]);
    }
  });

  it('count a split whole, not its parts or the transfers they made', () => {
    const month = monthOf(
      [bill(monthly('2026-01-10'), '2027-01-10')],
      [
        paid('2026-12-10', -1000, { id: 'whole' }),
        paid('2026-12-10', -300, {
          id: 'part',
          parent_id: 'whole',
          transfer_id: 'arrived',
        }),
        paid('2026-12-10', 300, {
          id: 'arrived',
          account: 'savings',
          transfer_id: 'part',
        }),
      ],
    );
    expect(month.paid).toMatchObject({ amount: -1000, count: 1 });
  });

  it('take money arriving for income when the schedule has no amount', () => {
    const month = monthOf(
      [bill(monthly('2026-01-10'), '2027-01-10', { _amount: null })],
      [paid('2026-12-10', 3000)],
    );
    expect(month.paid.count).toBe(0);
    expect(month.received).toMatchObject({ amount: 3000, count: 1 });
  });

  it('keep a bill a bill when money comes back for it', () => {
    const month = monthOf(
      [
        bill(monthly('2026-01-10'), '2027-01-10', {
          _amount: null,
          kind: 'bill',
        }),
      ],
      [paid('2026-12-10', 3000)],
    );
    expect(month.received.count).toBe(0);
    expect(month.paid).toMatchObject({ amount: 3000, count: 1 });
  });

  it('say how many dates have no payment linked', () => {
    const month = monthOf([
      bill({ frequency: 'weekly', start: '2026-12-01' }, '2026-12-15'),
    ]);
    expect(month.unmatched).toMatchObject({ amount: -2000, count: 2 });
    expect(month.left).toMatchObject({ amount: -3000, count: 3 });
  });

  it('say when they rest on an estimate, until the real amount is known', () => {
    const power = bill(monthly('2026-01-20'), '2026-12-20', {
      _amount: { num1: -12000, num2: -8000 },
      _amountOp: 'isbetween',
    });
    const before = monthOf([power]);
    expect(before.left).toMatchObject({ amount: -10000, isAbout: true });
    expect(before.occurrences[0].range).toEqual({ low: -12000, high: -8000 });

    const after = monthOf([power], [paid('2026-12-20', -9412)], {
      today: '2026-12-20',
    });
    expect(after.paid).toMatchObject({ amount: -9412, isAbout: false });

    const approx = bill(monthly('2026-01-20'), '2026-12-20', {
      _amountOp: 'isapprox',
    });
    expect(monthOf([approx]).left.isAbout).toBe(true);
  });

  it('count a payment whose amount is unknown instead of calling it zero', () => {
    const month = monthOf([
      bill(monthly('2026-01-20'), '2026-12-20'),
      bill(monthly('2026-01-21'), '2026-12-21', { id: 'b', _amount: null }),
    ]);
    expect(month.occurrences[1].amount).toBeNull();
    expect(month.left).toEqual({
      amount: -1000,
      count: 2,
      isAbout: false,
      unknownCount: 1,
    });
  });
});

/** The same numbers every run, so a failure can be run again. */
function randomFrom(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * below);
  };
}

type History = {
  schedule: MonthSchedule;
  transactions: ScheduleTransaction[];
  /** The payments made for each date that has passed. */
  truth: Map<string, string[]>;
  firstOwed: string;
};

/**
 * The dates of a schedule over a year and more, and how to write down a
 * payment for one of them: the test knows which, so it never asks the code.
 */
function startHistory(random: (below: number) => number, isWeekly: boolean) {
  const day = String(1 + random(28)).padStart(2, '0');
  const first = isWeekly
    ? monthUtils.addDays('2025-10-01', random(14))
    : `2025-10-${day}`;
  const dates = Array.from({ length: isWeekly ? 70 : 17 }, (_, index) =>
    isWeekly
      ? monthUtils.addDays(first, index * 7)
      : `${monthUtils.addMonths('2025-10', index)}-${day}`,
  );
  const settledCount = dates.filter(date => date < TODAY).length;
  const transactions: ScheduleTransaction[] = [];
  const truth = new Map(
    dates.slice(0, settledCount).map(date => [date, [] as string[]]),
  );
  const pay = (forDate: string, onDay: string, amount?: number) => {
    const id = String(transactions.length).padStart(3, '0');
    transactions.push(paid(onDay, amount ?? -(900 + random(200)), { id }));
    truth.get(forDate)?.push(id);
  };
  const finish = (firstOwed: string): History => ({
    schedule: bill(
      isWeekly ? { frequency: 'weekly', start: first } : monthly(first),
      firstOwed,
    ),
    transactions,
    truth,
    firstOwed,
  });
  return { dates, settledCount, pay, finish };
}

type Event =
  | 'on time'
  | 'early'
  | 'late'
  | 'in parts'
  | 'twice by mistake'
  | 'skipped'
  | 'missed'
  | 'missed, then paid with the next';

/** Anything can happen to a date, within a few days of it. */
function makeEventful(seed: number): History {
  const random = randomFrom(seed);
  const isWeekly = random(2) === 0;
  const { dates, settledCount, pay, finish } = startHistory(random, isWeekly);
  const mostEarly = isWeekly ? 1 : 5;
  const mostLate = isWeekly ? 2 : 10;
  // The last dates may all be missed: those are what is owed.
  const owed = random(4) === 0 ? 1 + random(2) : 0;
  const paidCount = settledCount - owed;

  let before: Event[] = [];
  for (let index = 0; index < paidCount; index++) {
    const date = dates[index];
    const isBetweenPaid: boolean =
      index > 0 &&
      index < paidCount - 1 &&
      !before.includes('skipped') &&
      !before.includes('missed');
    const events: Event[] = [
      'on time',
      'on time',
      'early',
      'late',
      'in parts',
      'skipped',
      'missed',
      ...(isBetweenPaid ? (['twice by mistake'] as const) : []),
      ...(index < paidCount - 1
        ? (['missed, then paid with the next'] as const)
        : []),
    ];
    const event = events[random(events.length)];
    switch (event) {
      case 'on time':
        pay(date, date);
        break;
      case 'early':
        pay(date, monthUtils.subDays(date, 1 + random(mostEarly)));
        break;
      case 'late':
        pay(date, monthUtils.addDays(date, 1 + random(mostLate)));
        break;
      case 'in parts':
        pay(date, date, -400);
        pay(date, monthUtils.addDays(date, 1 + random(mostEarly)), -600);
        break;
      case 'twice by mistake':
        pay(date, date);
        pay(date, monthUtils.addDays(date, 1));
        // Only a mistake when the next one is paid as well.
        index++;
        pay(dates[index], dates[index]);
        break;
      case 'missed, then paid with the next':
        pay(date, dates[index + 1]);
        pay(dates[index + 1], dates[index + 1]);
        index++;
        break;
      default:
        break;
    }
    before = [event, ...before].slice(0, 2);
  }
  return finish(dates[paidCount]);
}

/** Every date is paid, anywhere up to halfway to the dates around it. */
function makeUneven(seed: number): History {
  const random = randomFrom(seed);
  const isWeekly = random(2) === 0;
  const { dates, settledCount, pay, finish } = startHistory(random, isWeekly);
  const most = isWeekly ? 5 : 15;
  // Two payments can trade places; the first made is for the first due.
  const days = dates
    .slice(0, settledCount)
    .map(date => monthUtils.addDays(date, random(most * 2 + 1) - most))
    .sort();
  days.forEach((day, index) => pay(dates[index], day));
  return finish(dates[settledCount]);
}

/** Every date is paid about as many days early, or late. */
function makeSteady(seed: number): History {
  const random = randomFrom(seed);
  const isWeekly = random(2) === 0;
  const { dates, settledCount, pay, finish } = startHistory(random, isWeekly);
  const most = isWeekly ? 5 : 15;
  const usual = random(most * 2 + 1) - most;
  for (const date of dates.slice(0, settledCount)) {
    pay(date, monthUtils.addDays(date, usual));
  }
  return finish(dates[settledCount]);
}

describe('histories made at random', () => {
  const months = Array.from({ length: 18 }, (_, index) =>
    monthUtils.addMonths('2025-09', index),
  );
  const seeds = (length: number) =>
    Array.from({ length }, (_, index) => index + 1);

  /** What every month says was paid for each date, seen from one month each. */
  function readBack({ schedule, transactions, truth, firstOwed }: History) {
    const read = new Map([...truth.keys()].map(date => [date, [] as string[]]));
    const amounts = new Map(transactions.map(({ id, amount }) => [id, amount]));
    for (const month of months) {
      const result = monthOf([schedule], transactions, { month });
      for (const { date, state, transactions: paidBy } of result.occurrences) {
        const ids = paidBy.map(({ id }) => id).sort();
        // Paid, or not: never both, and what is owed says so.
        expect(state === 'paid').toBe(ids.length > 0);
        if (date < TODAY && state !== 'paid') {
          expect([date, state]).toEqual([
            date,
            date < firstOwed ? 'unmatched' : 'overdue',
          ]);
        }
        if (ids.length > 0) {
          expect(read.get(date) ?? []).toEqual([]);
          read.set(date, ids);
        }
      }
      const inMonth = [...read].filter(([date]) => date.startsWith(month));
      expect(result.paid.amount).toBe(
        inMonth
          .flatMap(([, ids]) => ids)
          .reduce((sum, id) => sum + (amounts.get(id) ?? 0), 0),
      );
    }
    // Every payment, for one date and no other.
    expect([...read.values()].flat().sort()).toEqual([...amounts.keys()]);
    return read;
  }

  it.each(seeds(150))('are read back, whatever happened (%i)', seed => {
    const history = makeEventful(seed);
    expect(readBack(history)).toEqual(history.truth);
  });

  it.each(seeds(60))('are read back, always early or late (%i)', seed => {
    const history = makeSteady(seed);
    expect(readBack(history)).toEqual(history.truth);
  });

  it('are read back when every payment is off by its own days', () => {
    const wrong = seeds(200).filter(seed => {
      const history = makeUneven(seed);
      const read = readBack(history);
      return [...history.truth].some(
        ([date, ids]) => read.get(date)?.join() !== ids.join(),
      );
    });
    // Weekly payments five days late twice are the same days as one week
    // missed and the next two paid early. Nothing can tell those apart.
    expect(wrong.length).toBeLessThanOrEqual(4);
    // Two hundred histories in one test: slow on a small machine.
  }, 60_000);
});

describe('the next date after a month', () => {
  const yearly: RecurConfig = { frequency: 'yearly', start: '2020-03-03' };

  it.each<[string, MonthSchedule, ScheduleTransaction[], string | null]>([
    [
      'is the one the app waits on',
      bill(yearly, '2027-03-03'),
      [],
      '2027-03-03',
    ],
    [
      'is the one after, when the payment has just arrived',
      bill(monthly('2026-01-12'), '2026-12-12'),
      [paid('2026-12-12')],
      '2027-01-12',
    ],
    [
      'is the one after, when it was paid ahead',
      bill(monthly('2026-01-01'), '2027-01-01'),
      [paid('2026-12-31')],
      '2027-02-01',
    ],
    [
      'is none for a single payment made',
      bill('2026-12-12', '2026-12-12'),
      [paid('2026-12-12')],
      null,
    ],
    [
      'is none once completed',
      bill(yearly, '2027-03-03', { completed: true }),
      [],
      null,
    ],
  ])('%s', (_, schedule, transactions, expected) => {
    expect(
      getNextExpected({
        schedule,
        transactions,
        accounts: ACCOUNTS,
        after: '2026-12-31',
      })?.date ?? null,
    ).toBe(expected);
  });
});
