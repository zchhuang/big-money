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

type Event = 'on time' | 'early' | 'late' | 'twice' | 'skipped' | 'missed';

/**
 * A year and more of one schedule, written down as it happens: each payment
 * is made for a date the test knows, so nothing here asks the code which.
 */
function makeHistory(seed: number) {
  const random = randomFrom(seed);
  const isWeekly = random(3) === 0;
  const interval = isWeekly ? 1 + random(2) : 1;
  const day = String(1 + random(28)).padStart(2, '0');
  const first = isWeekly
    ? monthUtils.addDays('2025-10-01', random(14))
    : `2025-10-${day}`;
  const dates = Array.from({ length: isWeekly ? 70 : 17 }, (_, index) =>
    isWeekly
      ? monthUtils.addDays(first, index * 7 * interval)
      : `${monthUtils.addMonths('2025-10', index)}-${day}`,
  );
  const mostEarly = isWeekly ? interval : 5;
  const mostLate = isWeekly ? 2 * interval : 10;
  const settledCount = dates.filter(date => date < TODAY).length;
  // The last dates may all be missed: those are what is owed.
  const owed = random(4) === 0 ? 1 + random(2) : 0;

  const transactions: ScheduleTransaction[] = [];
  const truth = new Map<string, { event: Event; ids: string[] }>();
  dates.slice(0, settledCount).forEach((date, index) => {
    const events: Event[] = [
      'on time',
      'on time',
      'early',
      'late',
      'twice',
      'skipped',
      'missed',
    ];
    const event =
      index >= settledCount - owed ? 'missed' : events[random(events.length)];
    const days =
      event === 'early'
        ? [-1 - random(mostEarly)]
        : event === 'late'
          ? [1 + random(mostLate)]
          : event === 'twice'
            ? [0, 1 + random(mostEarly)]
            : event === 'on time'
              ? [0]
              : [];
    const ids = days.map((offset, part) => {
      const id = `${date}#${part}`;
      transactions.push(
        paid(monthUtils.addDays(date, offset), -(100 + random(900)), { id }),
      );
      return id;
    });
    truth.set(date, { event, ids });
  });

  const schedule = bill(
    isWeekly ? { frequency: 'weekly', interval, start: first } : monthly(first),
    dates[settledCount - owed],
  );
  return {
    schedule,
    transactions,
    truth,
    firstOwed: dates[settledCount - owed],
  };
}

describe('histories made at random', () => {
  const months = Array.from({ length: 18 }, (_, index) =>
    monthUtils.addMonths('2025-09', index),
  );

  it.each(Array.from({ length: 300 }, (_, seed) => seed + 1))(
    'are read back as they happened (%i)',
    seed => {
      const { schedule, transactions, truth, firstOwed } = makeHistory(seed);
      const amounts = new Map(
        transactions.map(({ id, amount }) => [id, amount]),
      );
      const seen: string[] = [];

      for (const month of months) {
        const result = monthOf([schedule], transactions, { month });
        for (const occurrence of result.occurrences) {
          const expected = truth.get(occurrence.date);
          const ids = occurrence.transactions.map(({ id }) => id).sort();
          expect([occurrence.date, ids]).toEqual([
            occurrence.date,
            expected?.ids ?? [],
          ]);
          seen.push(...ids);
          if (expected && ids.length === 0) {
            expect(occurrence.state).toBe(
              occurrence.date < firstOwed ? 'unmatched' : 'overdue',
            );
          }
        }
        const paidHere = [...truth]
          .filter(([date]) => date.startsWith(month))
          .flatMap(([, { ids }]) => ids)
          .reduce((sum, id) => sum + (amounts.get(id) ?? 0), 0);
        expect(result.paid.amount).toBe(paidHere);
        const known = result.occurrences.filter(
          ({ state }) => state !== 'paid' && state !== 'unmatched',
        );
        expect(result.left.count).toBe(known.length);
      }
      // Every payment, in one month and no other.
      expect(seen.sort()).toEqual([...amounts.keys()].sort());
    },
  );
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
