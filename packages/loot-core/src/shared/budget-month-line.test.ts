import { describe, expect, it } from 'vitest';

import type { CategoryGroupEntity } from '#types/models';

import {
  buildMonthLine,
  getMonthLineRange,
  getSpendingCategories,
  isSpendingDue,
} from './budget-month-line';
import type { DaySpending, PaymentDue } from './budget-month-line';
import type { ScheduleOccurrence } from './schedule-month';

const categories = new Set(['food', 'home']);

function spend(date: string, amount: number, category = 'food'): DaySpending {
  return { date, category, amount: -amount };
}

function build({
  month = '2026-12',
  today = '2026-12-16',
  budgeted = 1000,
  spending = [],
  due = [],
}: {
  month?: string;
  today?: string;
  budgeted?: number;
  spending?: DaySpending[];
  due?: PaymentDue[];
}) {
  return buildMonthLine({ month, today, budgeted, spending, categories, due });
}

describe('buildMonthLine', () => {
  it('adds up what was spent, then the bills on their days', () => {
    const line = build({
      spending: [
        spend('2026-12-01', 300, 'home'),
        spend('2026-12-10', 50),
        spend('2026-12-10', 900, 'pay'),
      ],
      due: [{ date: '2026-12-20', amount: -100 }],
    });
    expect(line.days).toHaveLength(32);
    expect(line.days[0].spent).toBe(0);
    expect(line.days[9].spent).toBe(300);
    expect(line.days[16]).toMatchObject({ spent: 350, expected: 350 });
    expect(line.days[17].spent).toBeNull();
    expect(line.days[19].expected).toBe(350);
    expect(line.days[20].expected).toBe(450);
    expect(line).toMatchObject({
      spent: 350,
      due: { amount: 100, count: 1, unknownCount: 0 },
      left: 550,
      daysLeft: 15,
      perDay: 36,
      usual: null,
      status: 'under',
    });
  });

  it('puts what is overdue, also from last month, on today', () => {
    const line = build({
      due: [
        { date: '2026-11-28', amount: -40 },
        { date: '2026-12-03', amount: -5 },
        { date: '2026-12-16', amount: -7 },
      ],
    });
    expect(line.days[16].expected).toBe(52);
    expect(line.left).toBe(948);
  });

  it('counts a transaction dated after today, as the budget does', () => {
    const line = build({ spending: [spend('2026-12-25', 80)] });
    expect(line.days[16].spent).toBe(0);
    expect(line.days[24].expected).toBe(0);
    expect(line.days[25].expected).toBe(80);
    expect(line.spent).toBe(80);
  });

  it('says how many bills have no amount', () => {
    const line = build({
      due: [
        { date: '2026-12-20', amount: null },
        { date: '2026-12-21', amount: -10 },
      ],
    });
    expect(line.due).toEqual({ amount: 10, count: 2, unknownCount: 1 });
  });

  it('averages the finished months that had spending', () => {
    const line = build({
      spending: [
        // Nothing in September: the budget was not there yet.
        spend('2026-10-31', 200),
        spend('2026-11-10', 100),
        spend('2026-11-30', 300),
      ],
    });
    expect(line.days[10].usual).toBe(50);
    expect(line.days[30].usual).toBe(200);
    expect(line.usual).toBe(300);
  });

  it('ends a shorter month with all of a longer one', () => {
    const line = build({
      month: '2026-02',
      today: '2026-02-10',
      spending: [spend('2026-01-31', 90)],
    });
    expect(line.days[27].usual).toBe(0);
    expect(line.days[28].usual).toBe(90);
  });

  it('is tight when a usual month spends more than what is left', () => {
    const spending = [spend('2026-11-05', 500), spend('2026-11-25', 600)];
    // Usually 600 from here on, of which the bill is 150: 30 a day.
    const due = [{ date: '2026-12-25', amount: -150 }];
    const at = (budgeted: number) => build({ budgeted, spending, due });
    expect(at(599)).toMatchObject({
      perDay: 29,
      usualPerDay: 30,
      status: 'tight',
    });
    expect(at(600).status).toBe('onTrack');
    expect(at(149).status).toBe('over');
    expect(at(0).status).toBe('noBudget');
    // Bills beyond a usual month leave nothing to compare the rest with.
    const large = [{ date: '2026-12-25', amount: -700 }];
    expect(build({ budgeted: 701, spending, due: large })).toMatchObject({
      usualPerDay: null,
      status: 'under',
    });
  });

  it('has nothing to come in a month that is over', () => {
    const line = build({
      month: '2026-11',
      spending: [spend('2026-11-30', 1200)],
      due: [{ date: '2026-11-20', amount: -100 }],
    });
    expect(line).toMatchObject({
      when: 'past',
      today: 30,
      left: -200,
      perDay: null,
      status: 'over',
      due: { count: 0 },
    });
    expect(line.days.every(({ expected }) => expected === null)).toBe(true);
  });

  it('starts a month ahead from nothing, against finished months', () => {
    const line = build({
      month: '2027-02',
      spending: [spend('2026-11-30', 70), spend('2026-12-05', 999)],
      due: [{ date: '2027-02-01', amount: -60 }],
    });
    expect(line).toMatchObject({ when: 'future', today: 0, spent: 0 });
    expect(line.days[0].expected).toBe(0);
    expect(line.days[1].expected).toBe(60);
    expect(line.usual).toBe(70);
  });
});

it('reads the months a usual one is made of', () => {
  expect(getMonthLineRange('2026-06', '2026-12', '2026-12-16')).toEqual({
    start: '2026-03-01',
    end: '2026-12-31',
  });
  expect(getMonthLineRange('2027-02', '2027-02', '2026-12-16').start).toBe(
    '2026-09-01',
  );
});

it('counts the categories the total of each budget type counts', () => {
  const groups: CategoryGroupEntity[] = [
    {
      id: 'a',
      name: 'a',
      categories: [
        { id: 'shown', name: 'shown', group: 'a' },
        { id: 'hidden', name: 'hidden', group: 'a', hidden: true },
      ],
    },
    {
      id: 'b',
      name: 'b',
      hidden: true,
      categories: [{ id: 'within', name: 'within', group: 'b' }],
    },
    {
      id: 'c',
      name: 'c',
      is_income: true,
      categories: [{ id: 'pay', name: 'pay', group: 'c' }],
    },
  ];
  expect([...getSpendingCategories('envelope', groups)]).toEqual([
    'shown',
    'hidden',
    'within',
  ]);
  expect([...getSpendingCategories('tracking', groups)]).toEqual(['shown']);
});

describe('isSpendingDue', () => {
  const accounts = {
    transferAccounts: new Map([
      ['to-card', 'card'],
      ['to-loan', 'loan'],
    ]),
  };
  const offBudget = new Set(['loan']);
  const occurrence: ScheduleOccurrence = {
    scheduleId: 's',
    date: '2026-12-20',
    state: 'upcoming',
    flow: 'payment',
    amount: -10,
    isAbout: false,
    range: null,
    transactions: [],
  };
  const counts = (
    patch: Partial<ScheduleOccurrence>,
    _payee: string | null = 'shop',
    _account: string | null = 'checking',
  ) =>
    isSpendingDue(
      { ...occurrence, ...patch },
      { _account, _payee },
      accounts,
      offBudget,
    );

  it.each([
    ['a bill', counts({}), true],
    ['one without an amount', counts({ amount: null }), true],
    ['one that is paid', counts({ state: 'paid' }), false],
    ['one passed over', counts({ state: 'unmatched' }), false],
    ['income', counts({ flow: 'income', amount: 10 }), false],
    ['a card in the budget', counts({ flow: 'transfer' }, 'to-card'), false],
    ['a loan outside it', counts({}, 'to-loan'), true],
    ['a bill of an account outside it', counts({}, 'shop', 'loan'), false],
  ])('%s: %#', (_name, actual, expected) => {
    expect(actual).toBe(expected);
  });
});

describe('what is outside the month (L064)', () => {
  it('leaves out a group outside the month', () => {
    const groups: CategoryGroupEntity[] = [
      {
        id: 'a',
        name: 'a',
        categories: [{ id: 'food', name: 'f', group: 'a' }],
      },
      {
        id: 'out',
        name: 'out',
        categories: [{ id: 'one', name: 'o', group: 'out' }],
      },
    ];
    expect([
      ...getSpendingCategories('envelope', groups, new Set(['out'])),
    ]).toEqual(['food']);
  });

  it('takes sorted payments out of the month and of a usual month', () => {
    const line = build({
      spending: [
        spend('2026-11-03', 900),
        spend('2026-11-05', 100),
        spend('2026-12-04', 940, 'home'),
      ],
    });
    const without = buildMonthLine({
      month: '2026-12',
      today: '2026-12-16',
      budgeted: 1000,
      spending: [
        spend('2026-11-03', 900),
        spend('2026-11-05', 100),
        spend('2026-12-04', 940, 'home'),
      ],
      categories,
      due: [],
      leftOut: [
        { id: 'a', date: '2026-11-03', category: 'food', amount: -900 },
        { id: 'b', date: '2026-12-04', category: 'home', amount: -840 },
        { id: 'c', date: '2026-12-04', category: 'pay', amount: -5 },
      ],
    });
    expect(line).toMatchObject({ spent: 940, usual: 1000 });
    expect(without).toMatchObject({ spent: 100, usual: 100 });
    expect(without.days[4].spent).toBe(100);
  });
});
