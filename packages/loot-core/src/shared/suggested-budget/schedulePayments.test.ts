import type { ScheduleAccounts } from '#shared/schedule-kind';
import type { ScheduleTransaction } from '#shared/schedule-month';
import type { ScheduleEntity } from '#types/models';

import type { HistoryTransaction } from './models';
import { readSchedules } from './schedulePayments';

// Every name and figure is invented.
const accounts: ScheduleAccounts = {
  transferAccounts: new Map([
    ['to-card', 'card'],
    ['to-loan', 'loan'],
  ]),
  loanAccounts: new Set(['loan']),
};

function schedule(more: Partial<ScheduleEntity>): ScheduleEntity {
  return {
    id: 's',
    name: 'Gym',
    rule: 'r',
    next_date: '2027-01-05',
    completed: false,
    posts_transaction: false,
    tombstone: false,
    _account: 'checking',
    _payee: 'gym',
    _amount: -4_500,
    _amountOp: 'is',
    _date: { start: '2026-06-05', frequency: 'monthly', patterns: [] },
    _conditions: [],
    _actions: [],
    ...more,
  };
}

const past = {
  id: 't',
  date: '2026-11-05',
  amount: -4_500,
  account: 'checking',
  category: 'health',
  payee: 'gym',
  payeeName: 'Gym',
  schedule: null,
  transferId: null,
  isStartingBalance: false,
} satisfies HistoryTransaction;

const read = (...schedules: ScheduleEntity[]) => readWith([], ...schedules);
const readWith = (
  linked: ScheduleTransaction[],
  ...schedules: ScheduleEntity[]
) =>
  readSchedules({
    schedules,
    linked,
    known: new Set(['health', 'fun', 'food']),
    accounts,
    offBudget: new Set(['loan']),
    payeeNames: new Map(),
    transactions: [past],
    month: '2027-01',
    today: '2026-12-17',
  });

describe('readSchedules', () => {
  it('finds a payment of the month, in the last category of its payee', () => {
    expect(read(schedule({}))).toEqual({
      scheduled: [
        {
          scheduleId: 's',
          name: 'Gym',
          date: '2027-01-05',
          amount: 4_500,
          category: 'health',
        },
      ],
      bills: [],
    });
  });

  it('goes by the category its rule sets before that', () => {
    const { scheduled } = read(
      schedule({ _actions: [{ op: 'set', field: 'category', value: 'fun' }] }),
    );
    expect(scheduled).toMatchObject([{ category: 'fun' }]);
  });

  it.each([
    ['its last payment', ['food'], 'food'],
    ['none when its last payment was split', ['food', 'fun'], null],
  ])('goes by %s before its payee', (_name, categories, expected) => {
    const payments = categories.map(category => ({
      id: category,
      schedule: 's',
      account: 'checking',
      date: '2026-11-05',
      amount: -4_500,
      category,
    }));
    expect(readWith(payments, schedule({})).scheduled).toMatchObject([
      { category: expected },
    ]);
  });

  it('leaves out paying a card in the budget, not a loan outside it', () => {
    const { scheduled } = read(
      schedule({ id: 'card', _payee: 'to-card' }),
      schedule({ id: 'loan', _payee: 'to-loan' }),
    );
    expect(scheduled.map(({ scheduleId }) => scheduleId)).toEqual(['loan']);
  });

  it('leaves out income', () => {
    expect(read(schedule({ _amount: 90_000 })).scheduled).toEqual([]);
  });

  it('reads how often a longer bill comes, and when it is next', () => {
    const yearly = schedule({
      next_date: '2027-03-04',
      _date: { start: '2026-03-04', frequency: 'yearly', patterns: [] },
    });
    expect(read(yearly)).toMatchObject({
      scheduled: [],
      bills: [{ everyMonths: 12, nextDate: '2027-03-04', amount: 4_500 }],
    });
  });
});
