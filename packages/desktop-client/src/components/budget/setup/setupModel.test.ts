import {
  findSortItems,
  seasonalMonthId,
} from '@actual-app/core/shared/suggested-budget/classify';
import type {
  HistoryTransaction,
  SortItem,
} from '@actual-app/core/shared/suggested-budget/models';
import { suggestBudget } from '@actual-app/core/shared/suggested-budget/suggestBudget';
import type { CategoryGroupEntity } from '@actual-app/core/types/models';

import {
  aYearAfter,
  buildSetupPlan,
  getFullMonths,
  getLookBackColumns,
  getSorted,
  toSetupGroups,
} from './setupModel';
import type { Choices } from './setupModel';

// An invented household's 2016, budgeting January 2017. Whole units here,
// cents in the transactions.
const TODAY = '2017-01-01';
const MONTH = '2017-01';
const MONTHS = Array.from(
  { length: 12 },
  (_, index) => `2016-${String(index + 1).padStart(2, '0')}`,
);
const UNIT = 100;

const groups = [
  {
    id: 'living',
    name: 'Living',
    is_income: false,
    hidden: false,
    sort_order: 0,
    categories: ['rent', 'food', 'car', 'insurance', 'investing', 'gifts'].map(
      id => ({
        id,
        name: id[0].toUpperCase() + id.slice(1),
        group: 'living',
        is_income: false,
        hidden: false,
        sort_order: 0,
      }),
    ),
  },
] as unknown as CategoryGroupEntity[];

function spend(
  date: string,
  category: string,
  amount: number,
  payee: string | null = null,
  payeeName: string | null = null,
): HistoryTransaction {
  return {
    id: `${date}-${category}-${amount}`,
    date,
    amount: -amount * UNIT,
    account: 'checking',
    category,
    payee,
    payeeName,
    schedule: null,
    transferId: null,
    isStartingBalance: false,
  };
}

const FOOD = [251, 238, 262, 249, 255, 244, 260, 241, 252, 248, 257, 243];
const history: HistoryTransaction[] = [
  {
    ...spend('2016-01-01', 'rent', 0),
    id: 'opening',
    amount: 5_000 * UNIT,
    category: null,
    isStartingBalance: true,
  },
  ...MONTHS.flatMap((month, index) => [
    spend(`${month}-01`, 'rent', 1_200),
    spend(`${month}-09`, 'food', FOOD[index]),
    spend(`${month}-14`, 'car', 60),
    ...(month === '2016-12'
      ? [3, 8, 12, 17, 21].map(day =>
          spend(`${month}-${String(day).padStart(2, '0')}`, 'gifts', 103),
        )
      : [spend(`${month}-20`, 'gifts', 30)]),
  ]),
  spend('2016-10-21', 'car', 840, 'garage', 'Sample Garage'),
  spend('2016-03-11', 'insurance', 1_140, 'insurer', 'Sample Insurer'),
  ...['2016-02-15', '2016-08-15'].map(date => ({
    ...spend(date, 'investing', 5_000, 'to-brokerage', 'Sample Brokerage'),
    isToOffBudget: true,
  })),
];

function analyse(choices: Choices, transactions = history, window = 6) {
  const input = {
    groups,
    month: MONTH,
    today: TODAY,
    unit: UNIT,
    transactions,
    olderAccounts: new Set<string>(),
    scheduled: [],
    bills: [],
    budgeted: {},
    saved: {},
    countedOneOffs: new Set<string>(),
    window,
    lookBack: 12,
  };
  const items = findSortItems(input);
  const suggestion = suggestBudget({
    ...input,
    sorted: getSorted(items, choices),
  });
  const setupGroups = toSetupGroups({ suggestion, items, choices, unit: UNIT });
  const category = (id: string) =>
    setupGroups.flatMap(group => group.categories).find(c => c.id === id);
  return { suggestion, items, setupGroups, category };
}

const itemFor = (items: SortItem[], category: string) =>
  items.find(item => item.category === category)!;

describe('the look back', () => {
  it('shows the twelve full months, and a usual one from the window', () => {
    const { suggestion } = analyse({});
    expect(getFullMonths(suggestion)).toEqual(MONTHS);
    expect(suggestion.coverage.full).toEqual(MONTHS.slice(6));
    expect(analyse({}, history, 12).suggestion.coverage.full).toEqual(MONTHS);
  });

  it('works a usual month out from the chosen window', () => {
    const food = (window: number) =>
      analyse({}, history, window).category('food')!;
    expect(food(3).usualMonths).toBe(3);
    expect(food(3).usual!.average).toBe(
      Math.round(((248 + 257 + 243) / 3) * UNIT),
    );
    expect(food(12).usualMonths).toBe(12);
  });
});

describe('the payments to sort', () => {
  it('suggests what each lump is, and why, without choosing', () => {
    const { items } = analyse({});
    expect(
      items.map(({ transactionId, suggested, reason }) => [
        transactionId,
        suggested,
        reason.type,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['2016-02-15-investing-5000', 'moved', 'offBudgetTransfer'],
        ['2016-08-15-investing-5000', 'moved', 'offBudgetTransfer'],
        ['2016-03-11-insurance-1140', 'yearly', 'onlyPaymentInCategory'],
        ['2016-10-21-car-840', 'oneOff', 'farAboveUsual'],
        [seasonalMonthId('gifts', '2016-12'), 'usual', 'seasonalMonth'],
      ]),
    );
  });

  it('asks about nothing with under three full months', () => {
    const short = history.filter(({ date }) => date >= '2016-11-01');
    expect(analyse({}, short).items).toEqual([]);
  });
});

describe('sorting changes the amounts and reasons', () => {
  it('leaves an unsorted repair out, as suggested', () => {
    const car = analyse({}).category('car')!;
    expect(car.amount).toBe(60 * UNIT);
    expect(car.base.basis).toBe('steady');
    expect(
      car.leftOut.map(({ amount, isChosen }) => [amount, isChosen]),
    ).toEqual([[840 * UNIT, false]]);
    // The repair stands back on top of October.
    expect(car.months.find(({ month }) => month === '2016-10')).toEqual({
      month: '2016-10',
      spent: 900 * UNIT,
      leftOut: 840 * UNIT,
    });
  });

  it('counts the repair when it is called usual', () => {
    const { items } = analyse({});
    const repair = itemFor(items, 'car');
    const car = analyse({ [repair.transactionId]: 'usual' }).category('car')!;
    // Average of (5 × 60 + 900) / 6 = 200, plus 10%.
    expect(car.amount).toBe(220 * UNIT);
    expect(car.base.basis).toBe('usual');
    expect(car.leftOut).toEqual([]);
  });

  it('spreads a yearly premium over twelve months', () => {
    const { items } = analyse({});
    const premium = itemFor(items, 'insurance');
    const insurance = analyse({ [premium.transactionId]: 'yearly' }).category(
      'insurance',
    )!;
    expect(insurance.amount).toBe(95 * UNIT);
    expect(insurance.yearly.map(({ perMonth }) => perMonth)).toEqual([
      95 * UNIT,
    ]);
  });

  it('budgets nothing for a premium called a one-off', () => {
    const { items } = analyse({});
    const premium = itemFor(items, 'insurance');
    const insurance = analyse({ [premium.transactionId]: 'oneOff' }).category(
      'insurance',
    )!;
    expect(insurance.amount).toBe(0);
  });

  it('never counts money moved to investments as spending', () => {
    expect(analyse({}).category('investing')!.amount).toBe(0);
  });
});

describe('a month that stood out', () => {
  it('is spread over the year when called yearly, with no schedule', () => {
    const id = seasonalMonthId('gifts', '2016-12');
    const usual = analyse({ [id]: 'usual' });
    const yearly = analyse({ [id]: 'yearly' });
    const gifts = yearly.category('gifts')!;
    expect(gifts.yearly.map(({ key }) => key)).toEqual([id]);
    expect(usual.category('gifts')!.yearly).toEqual([]);
    expect(gifts.yearly[0].perMonth).toBeGreaterThan(0);

    const plan = buildSetupPlan({
      month: MONTH,
      groups: yearly.setupGroups,
      edits: {},
      items: yearly.items,
      choices: { [id]: 'yearly' },
      transactions: history,
      moveExisting: false,
    });
    expect(plan.choices).toEqual([{ transactionId: id, kind: 'yearly' }]);
    expect(plan.yearly).toEqual([]);
  });
});

describe('getLookBackColumns', () => {
  it('splits each month by kind', () => {
    const { items } = analyse({});
    const { suggestion } = analyse({});
    const columns = getLookBackColumns({ suggestion, items, choices: {} });
    expect(columns).toHaveLength(12);
    const march = columns[2];
    expect(march.isUsualMonth).toBe(false);
    expect(march.byKind).toEqual({
      usual: (1_200 + 262 + 60 + 30) * UNIT,
      yearly: 1_140 * UNIT,
      oneOff: 0,
      moved: 0,
    });
    expect(columns[7].byKind.moved).toBe(5_000 * UNIT);
    expect(columns[9].byKind.oneOff).toBe(840 * UNIT);
  });
});

describe('buildSetupPlan', () => {
  it('writes only what was chosen, and moves nothing unless asked', () => {
    const { items } = analyse({});
    const premium = itemFor(items, 'insurance');
    const repair = itemFor(items, 'car');
    const choices: Choices = {
      [premium.transactionId]: 'yearly',
      [repair.transactionId]: 'oneOff',
    };
    const { setupGroups } = analyse(choices);
    const plan = buildSetupPlan({
      month: MONTH,
      groups: setupGroups,
      edits: { food: 300 * UNIT },
      items,
      choices,
      transactions: history,
      moveExisting: false,
    });
    expect(plan.moveExisting).toBe(false);
    expect(plan.choices).toEqual([
      { transactionId: premium.transactionId, kind: 'yearly' },
      { transactionId: repair.transactionId, kind: 'oneOff' },
    ]);
    expect(plan.yearly).toEqual([
      {
        transactionId: premium.transactionId,
        payee: 'insurer',
        category: 'insurance',
        amount: 1_140 * UNIT,
        nextDate: '2017-03-11',
      },
    ]);
    expect(plan.amounts).toEqual(
      expect.arrayContaining([
        { category: 'food', amount: 300 * UNIT, was: 0 },
        { category: 'car', amount: 60 * UNIT, was: 0 },
        { category: 'insurance', amount: 95 * UNIT, was: 0 },
      ]),
    );
    expect(plan.amounts.map(({ category }) => category)).not.toContain(
      'investing',
    );
  });
});

describe('aYearAfter', () => {
  it('keeps the day, and makes February 29 the 28th', () => {
    expect(aYearAfter('2016-03-11')).toBe('2017-03-11');
    expect(aYearAfter('2016-02-29')).toBe('2017-02-28');
  });
});
