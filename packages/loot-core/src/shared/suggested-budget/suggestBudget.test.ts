import type { CategoryGroupEntity } from '#types/models';

import type { HistoryTransaction, ScheduledPayment } from './models';
import { getSteadiness, suggestBudget } from './suggestBudget';
import type { SuggestBudgetInput } from './suggestBudget';

// Every name and figure is invented. Amounts here are whole units; the model
// gets cents.
const TODAY = '2026-12-17';
const MONTHS = ['06', '07', '08', '09', '10', '11'].map(m => `2026-${m}`);

const groups = [
  {
    id: 'living',
    name: 'Living',
    categories: ['rent', 'food', 'car', 'insurance', 'health', 'gifts'].map(
      id => ({ id, name: id, group: 'living' }),
    ),
  },
  {
    id: 'income',
    name: 'Income',
    is_income: true,
    categories: [{ id: 'pay', name: 'Pay', group: 'income', is_income: true }],
  },
] satisfies CategoryGroupEntity[];

let nextId = 0;
function tx(
  date: string,
  category: string | null,
  spent: number,
  more: Partial<HistoryTransaction> = {},
): HistoryTransaction {
  return {
    id: `t${nextId++}`,
    date,
    amount: Math.round(-spent * 100),
    account: 'checking',
    category,
    payee: null,
    payeeName: null,
    schedule: null,
    transferId: null,
    isStartingBalance: false,
    ...more,
  };
}

const opening = (date: string, more: Partial<HistoryTransaction> = {}) =>
  tx(date, 'pay', -500, { isStartingBalance: true, ...more });

/** One figure a month, as many small purchases. */
const monthly = (category: string, spent: number[]) =>
  spent.flatMap((total, index) =>
    ['03', '10', '17', '24'].map(day =>
      tx(`${MONTHS[index]}-${day}`, category, total / 4),
    ),
  );

const food = monthly('food', [436, 478, 412, 455, 443, 461]);
const rent = MONTHS.map(month => tx(`${month}-01`, 'rent', 1200));
const history = [opening('2026-06-01'), ...rent, ...food];

function suggest(
  transactions: HistoryTransaction[],
  more: Partial<SuggestBudgetInput> = {},
) {
  const result = suggestBudget({
    groups,
    month: '2027-01',
    today: TODAY,
    unit: 100,
    transactions,
    olderAccounts: new Set(),
    scheduled: [],
    bills: [],
    budgeted: {},
    saved: {},
    countedOneOffs: new Set(),
    ...more,
  });
  return {
    ...result,
    of: (id: string) =>
      result.groups.flatMap(g => g.categories).find(c => c.id === id)!,
  };
}

const payment = (
  category: string | null,
  amount: number,
  more: Partial<ScheduledPayment> = {},
): ScheduledPayment => ({
  scheduleId: 'planned',
  name: 'Dentist',
  date: '2027-01-14',
  amount: amount * 100,
  category,
  ...more,
});

describe('the amount', () => {
  it('is a usual month with a tenth more, to the next five', () => {
    const { of } = suggest(history);
    // 447.50 on average, 492.25 with room.
    expect(of('food')).toMatchObject({
      amount: 49_500,
      basis: 'usual',
      usual: { average: 44_750, low: 41_200, high: 47_800 },
      isReady: true,
    });
  });

  it('has no room on what is the same every month', () => {
    expect(suggest(history).of('rent')).toMatchObject({
      amount: 120_000,
      basis: 'steady',
    });
  });

  it('follows a price that went up a little', () => {
    const { of } = suggest([
      ...history,
      ...MONTHS.map((month, i) => tx(`${month}-05`, 'health', i < 4 ? 46 : 47)),
    ]);
    expect(of('health')).toMatchObject({ amount: 4_700, basis: 'steady' });
  });

  it('takes refunds off, and never suggests less than nothing', () => {
    const { of } = suggest([
      ...history,
      ...monthly('car', [100, 100, 100, 100, 100, 100]),
      tx('2026-09-20', 'car', -60),
      tx('2026-09-20', 'gifts', -90),
    ]);
    expect(of('car').usual).toEqual({
      average: 9_000,
      low: 4_000,
      high: 10_000,
      median: 10_000,
      p25: 10_000,
      p75: 10_000,
    });
    expect(of('gifts')).toMatchObject({ amount: 0, isReady: false });
  });

  it('leaves out the running month', () => {
    const { of } = suggest([...history, tx('2026-12-02', 'food', 5_000)]);
    expect(of('food').amount).toBe(49_500);
  });
});

describe('how steady a category is', () => {
  it.each([
    ['steady', [100, 110, 95, 105, 100, 108]],
    ['varies', [100, 150, 80, 110, 95, 120]],
    ['comesAndGoes', [0, 60, 0, 55, 0, 60]],
  ])('%s', (expected, months) => {
    const { of } = suggest([...history, ...monthly('gifts', months)]);
    expect(getSteadiness(of('gifts'))).toBe(expected);
  });
});

describe('a one-off', () => {
  const party = tx('2026-10-17', 'food', 400, { payeeName: 'Harbor Room' });

  it('does not raise the usual month, and is named', () => {
    const { of, months } = suggest([...history, party]);
    expect(of('food')).toMatchObject({
      amount: 49_500,
      oneOffs: [{ id: party.id, payeeName: 'Harbor Room', amount: 40_000 }],
    });
    expect(months.find(({ month }) => month === '2026-10')).toMatchObject({
      spent: 204_300,
      leftOut: 40_000,
    });
  });

  it('counts when the person wants it', () => {
    const { of } = suggest([...history, party], {
      countedOneOffs: new Set([party.id]),
    });
    expect(of('food').usual?.average).toBe(Math.round(44_750 + 40_000 / 6));
    expect(of('food').oneOffs).toMatchObject([{ isCounted: true }]);
    expect(of('food').amount).toBe(57_000);
  });

  it('is the only spending of a category that is otherwise unused', () => {
    const { of } = suggest([...history, tx('2026-10-22', 'car', 640)]);
    expect(of('car')).toMatchObject({ amount: 0, basis: 'nothing' });
    expect(of('car').oneOffs).toHaveLength(1);
  });

  it('is not a month of many purchases', () => {
    const { of } = suggest([
      ...history,
      ...monthly('gifts', [40, 40, 40, 40, 40, 40]),
      ...Array.from({ length: 12 }, () => tx('2026-11-20', 'gifts', 25)),
    ]);
    expect(of('gifts').oneOffs).toEqual([]);
    expect(of('gifts').usual?.high).toBe(34_000);
  });

  it('is the odd purchase, not the larger payment each month has', () => {
    const boiler = tx('2026-10-20', 'rent', 840);
    const { of } = suggest([...history, boiler]);
    expect(of('rent')).toMatchObject({
      amount: 120_000,
      basis: 'steady',
      oneOffs: [{ id: boiler.id, amount: 84_000 }],
    });
  });

  it('is never a scheduled payment', () => {
    const { of } = suggest([
      ...history,
      tx('2026-10-22', 'car', 640, { schedule: 's' }),
    ]);
    expect(of('car').oneOffs).toEqual([]);
  });
});

describe('bills that come less often', () => {
  const bill = {
    key: 's',
    name: 'Car insurance',
    payee: 'insurer',
    scheduleId: 's',
    category: 'insurance',
    amount: 70_800,
    everyMonths: 6,
    nextDate: '2027-03-04',
  };
  const paid = tx('2026-09-04', 'insurance', 708, {
    schedule: 's',
    payee: 'insurer',
  });

  it('are spread over the months, exactly', () => {
    const { of, usualMonth } = suggest([...history, paid], { bills: [bill] });
    expect(of('insurance')).toMatchObject({ amount: 11_800, basis: 'bill' });
    expect(usualMonth).toBe(120_000 + 44_750 + 11_800);
  });

  it('need what is not saved yet in the month they are due', () => {
    const due = payment('insurance', 708, { scheduleId: 's' });
    const input = { bills: [bill], scheduled: [due] };
    expect(suggest([...history, paid], input).of('insurance')).toMatchObject({
      amount: 70_800,
      basis: 'scheduled',
    });
    expect(
      suggest([...history, paid], {
        ...input,
        saved: { insurance: 59_000 },
      }).of('insurance').amount,
    ).toBe(11_800);
  });

  it('are found in the history when nobody scheduled them', () => {
    const water = ['2026-07-12', '2026-10-11'].map(date =>
      tx(date, 'health', 300, { payee: 'p', payeeName: 'Waterworks' }),
    );
    const { of } = suggest([...history, ...water]);
    expect(of('health')).toMatchObject({
      amount: 10_000,
      basis: 'bill',
      oneOffs: [],
      bills: [{ name: 'Waterworks', everyMonths: 3, nextDate: null }],
    });
  });
});

describe('scheduled payments', () => {
  it('are the least a month gets', () => {
    const { of } = suggest(history, { scheduled: [payment('food', 600)] });
    expect(of('food')).toMatchObject({ amount: 60_000, basis: 'scheduled' });
  });

  it('do not add to what they are already part of', () => {
    const { of } = suggest(history, { scheduled: [payment('food', 120)] });
    expect(of('food')).toMatchObject({ amount: 49_500, basis: 'usual' });
  });

  it('are named when no category is known for them', () => {
    const { unplaced } = suggest(history, { scheduled: [payment(null, 50)] });
    expect(unplaced).toMatchObject([{ name: 'Dentist' }]);
  });
});

describe('what is budgeted already', () => {
  it('is not ready to be replaced', () => {
    const { of } = suggest(history, { budgeted: { food: 40_000 } });
    expect(of('food')).toMatchObject({ budgeted: 40_000, isReady: false });
    expect(of('rent').isReady).toBe(true);
  });
});

describe('the months it rests on', () => {
  it('start after the one the bank was connected in', () => {
    const { coverage, months } = suggest([
      opening('2026-08-12'),
      ...history.filter(({ date }) => date >= '2026-08-12'),
    ]);
    expect(coverage).toEqual({
      full: ['2026-09', '2026-10', '2026-11'],
      firstFull: '2026-09',
      partial: { month: '2026-08', start: '2026-08-12', account: 'checking' },
    });
    expect(months.map(({ kind }) => kind)).toEqual([
      'partial',
      'full',
      'full',
      'full',
      'soFar',
    ]);
  });

  const card = { account: 'card' };
  const cardSpending = ['2026-10-20', '2026-11-20', '2026-12-10'].map(date =>
    tx(date, 'food', 300, card),
  );

  it('wait for a card that was in use before it was connected', () => {
    const { coverage } = suggest([
      ...history,
      opening('2026-10-09', { ...card, amount: -20_000 }),
      ...cardSpending,
    ]);
    expect(coverage.full).toEqual(['2026-11']);
    expect(coverage.partial).toMatchObject({ start: '2026-10-09', ...card });
  });

  it('do not wait for a new card, or one that is hardly used', () => {
    const isNew = suggest([...history, ...cardSpending]);
    expect(isNew.coverage.full).toEqual(MONTHS);
    const hardlyUsed = suggest([
      ...history,
      opening('2026-10-09', card),
      tx('2026-11-20', 'food', 5, card),
    ]);
    expect(hardlyUsed.coverage.full).toEqual(MONTHS);
  });

  it('all count when the history goes back further than was read', () => {
    const { coverage } = suggest(
      history.filter(({ date }) => date >= '2026-06-03'),
      { olderAccounts: new Set(['checking']) },
    );
    expect(coverage).toMatchObject({ full: MONTHS, partial: null });
  });

  it('skip one with nothing in it', () => {
    const { coverage } = suggest(
      history.filter(({ date }) => !date.startsWith('2026-08')),
    );
    expect(coverage.full).not.toContain('2026-08');
    expect(coverage.full).toHaveLength(5);
  });
});

describe('with too little history', () => {
  it('one month marks only scheduled payments as ready', () => {
    const { of } = suggest(
      [
        opening('2026-10-12'),
        ...history.filter(({ date }) => date > '2026-10-12'),
        tx('2026-11-08', 'car', 900),
      ],
      { scheduled: [payment('rent', 1200)] },
    );
    expect(of('rent')).toMatchObject({
      amount: 120_000,
      basis: 'scheduled',
      isReady: true,
    });
    // What was spent, with no room: nobody knows yet that it is usual.
    expect(of('food')).toMatchObject({ amount: 46_500, isReady: false });
    // One month cannot say that anything is out of line.
    expect(of('car').oneOffs).toEqual([]);
  });

  it('no full month leaves what is scheduled', () => {
    const { groups: found, usualMonth } = suggest(
      [opening('2026-11-12'), tx('2026-11-20', 'food', 80)],
      { scheduled: [payment('rent', 1200)] },
    );
    expect(usualMonth).toBeNull();
    expect(found.flatMap(g => g.categories)).toMatchObject([
      { id: 'rent', amount: 120_000, usual: null, isReady: true },
    ]);
  });

  it('no history at all is no error', () => {
    expect(suggest([])).toMatchObject({ groups: [], usualIncome: null });
  });
});

describe('beside the amounts', () => {
  it('counts spending without a category, and no moves between accounts', () => {
    const { uncategorized } = suggest([
      ...history,
      tx('2026-11-03', null, 60),
      tx('2026-11-04', null, 900, { transferId: 'other-side' }),
      tx('2026-12-04', null, 70),
    ]);
    expect(uncategorized).toEqual({ count: 1, perMonth: 1_000 });
  });

  it('averages income without starting balances', () => {
    const { usualIncome } = suggest([
      ...history,
      ...MONTHS.map(month => tx(`${month}-15`, 'pay', -3_000)),
    ]);
    expect(usualIncome).toBe(300_000);
  });
});
