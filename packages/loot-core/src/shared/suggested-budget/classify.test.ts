import type { CategoryGroupEntity } from '#types/models';

import { findNewPayments, findSortItems, seasonalMonthId } from './classify';
import type { HistoryTransaction, SpendingKind } from './models';
import { suggestBudget } from './suggestBudget';
import type { SuggestBudgetInput } from './suggestBudget';

// The design doc's invented household: twelve full months, December 2025 to
// November 2026, budgeting January 2027. Every name and figure is invented.
// Amounts here are whole units; the model gets cents.
const TODAY = '2026-12-17';
const MONTHS = [
  '2025-12',
  ...['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11'].map(
    m => `2026-${m}`,
  ),
];
const CATEGORIES = [
  'rent',
  'groceries',
  'car',
  'upkeep',
  'gifts',
  'insurance',
  'taxes',
  'investing',
];

const groups = [
  {
    id: 'living',
    name: 'Living',
    categories: CATEGORIES.map(id => ({ id, name: id, group: 'living' })),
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

/** One figure a month, paid as `count` purchases of the same size. */
const monthly = (category: string, spent: number[], count = 3) =>
  spent.flatMap((total, index) =>
    Array.from({ length: count }, (_, i) =>
      tx(
        `${MONTHS[index]}-${String(3 + i * 7).padStart(2, '0')}`,
        category,
        total / count,
      ),
    ),
  );

const repair = tx('2026-09-14', 'car', 840, {
  payee: 'garage',
  payeeName: 'Northside Garage',
});
const heater = tx('2026-07-09', 'upkeep', 1900, {
  payee: 'plumbing',
  payeeName: 'Sample Plumbing',
});
const premium = tx('2026-03-04', 'insurance', 1140, {
  payee: 'insurer',
  payeeName: 'Sample Insurer',
});
const taxes = tx('2026-04-15', 'taxes', 6200, {
  payee: 'tax',
  payeeName: 'Sample Tax Office',
});
const brokerage = ['2026-02-02', '2026-08-03'].map(date =>
  tx(date, 'investing', 5000, {
    payee: 'to-brokerage',
    payeeName: 'Transfer to Sample Brokerage',
    transferId: `other-side-${date}`,
    isToOffBudget: true,
  }),
);
// Many presents in December, not one purchase.
const december = Array.from({ length: 14 }, (_, i) =>
  tx(`2025-12-${String(4 + i).padStart(2, '0')}`, 'gifts', 40),
);

const year = [
  tx('2025-12-01', 'pay', -500, { isStartingBalance: true }),
  ...MONTHS.map(month =>
    tx(`${month}-01`, 'rent', 1850, { payee: 'landlord', payeeName: 'Rent' }),
  ),
  ...monthly(
    'groceries',
    [471, 436, 478, 412, 455, 443, 461, 429, 447, 438, 420, 452],
  ),
  // About 60 a month: parking and car washes.
  ...monthly('car', [61, 59, 60, 62, 58, 60, 58, 62, 60, 57, 63, 60]),
  ...monthly('upkeep', [40, 75, 22, 90, 55, 30, 68, 85, 60, 45, 70, 95]),
  ...monthly('gifts', [0, 30, 25, 40, 60, 35, 50, 40, 45, 55, 38, 47], 1),
  ...december,
  repair,
  heater,
  premium,
  taxes,
  ...brokerage,
];

const base: SuggestBudgetInput = {
  groups,
  month: '2027-01',
  today: TODAY,
  unit: 100,
  transactions: year,
  olderAccounts: new Set(),
  scheduled: [],
  bills: [],
  budgeted: {},
  saved: {},
};

function suggest(more: Partial<SuggestBudgetInput> = {}) {
  const result = suggestBudget({ ...base, ...more });
  return {
    ...result,
    of: (id: string) =>
      result.groups.flatMap(g => g.categories).find(c => c.id === id)!,
  };
}

const items = () => findSortItems(base);

describe('the payments setup asks about', () => {
  it('are each lump of the year, with what it looks like and why', () => {
    expect(items()).toEqual([
      expect.objectContaining({
        transactionId: taxes.id,
        amount: 620_000,
        payeeName: 'Sample Tax Office',
        suggested: 'yearly',
        reason: { type: 'onlyPaymentInCategory', months: 12 },
      }),
      expect.objectContaining({
        transactionId: brokerage[0].id,
        month: '2026-02',
        amount: 500_000,
        suggested: 'moved',
        reason: { type: 'offBudgetTransfer' },
      }),
      expect.objectContaining({
        transactionId: brokerage[1].id,
        month: '2026-08',
        suggested: 'moved',
      }),
      expect.objectContaining({
        transactionId: heater.id,
        amount: 190_000,
        category: 'upkeep',
        suggested: 'oneOff',
        reason: { type: 'farAboveUsual', times: 32 },
      }),
      expect.objectContaining({
        transactionId: premium.id,
        suggested: 'yearly',
        reason: { type: 'onlyPaymentInCategory', months: 12 },
      }),
      expect.objectContaining({
        transactionId: repair.id,
        amount: 84_000,
        suggested: 'oneOff',
        reason: { type: 'farAboveUsual', times: 14 },
      }),
      {
        transactionId: seasonalMonthId('gifts', '2025-12'),
        date: '2025-12-01',
        month: '2025-12',
        amount: 52_000,
        payeeName: null,
        category: 'gifts',
        suggested: 'usual',
        reason: { type: 'seasonalMonth', usual: 4_000 },
      },
    ]);
  });

  it('find a cost paid a year apart, but not rent paid every month', () => {
    const renewal = (date: string) =>
      tx(date, 'upkeep', 300, { payee: 'alarm', payeeName: 'Sample Alarm' });
    const later = renewal('2026-11-20');
    const found = findSortItems({
      ...base,
      transactions: [
        ...year,
        tx('2025-11-01', 'rent', 1850, { payee: 'landlord' }),
        renewal('2025-11-24'),
        later,
      ],
    });
    expect(found).toContainEqual(
      expect.objectContaining({
        transactionId: later.id,
        suggested: 'yearly',
        reason: { type: 'aYearApart', previousDate: '2025-11-24' },
      }),
    );
    expect(found.some(({ category }) => category === 'rent')).toBe(false);
  });

  it('leave out groups outside the month and scheduled payments', () => {
    const found = findSortItems({
      ...base,
      transactions: year.map(entry =>
        entry.id === premium.id ? { ...entry, schedule: 's' } : entry,
      ),
      outsideGroups: new Set(['living']),
    });
    expect(found).toEqual([]);
    expect(
      findSortItems({
        ...base,
        transactions: year.map(entry =>
          entry.id === premium.id ? { ...entry, schedule: 's' } : entry,
        ),
      }).some(({ transactionId }) => transactionId === premium.id),
    ).toBe(false);
  });

  it('are none without a full month', () => {
    expect(
      findSortItems({ ...base, transactions: [tx('2026-12-02', 'car', 900)] }),
    ).toEqual([]);
  });
});

describe('the design doc comparison', () => {
  it('suggests 70 for Car: six months without the 840 repair, plus 10%', () => {
    const { of, coverage } = suggest();
    expect(coverage.full).toEqual(MONTHS.slice(-6));
    expect(of('car')).toMatchObject({
      amount: 7_000,
      basis: 'usual',
      oneOffs: [
        { id: repair.id, payeeName: 'Northside Garage', amount: 84_000 },
      ],
    });
    expect(of('car').usual).toMatchObject({ average: 6_000, median: 6_000 });
  });

  it('gives 95 for insurance only once it is sorted yearly', () => {
    expect(suggest().of('insurance')).toBeUndefined();
    const { of, usualMonth } = suggest({
      sorted: { [premium.id]: 'yearly' },
    });
    expect(of('insurance')).toMatchObject({
      amount: 9_500,
      basis: 'bill',
      bills: [{ name: 'Sample Insurer', amount: 114_000, everyMonths: 12 }],
    });
    expect(usualMonth! - suggest().usualMonth!).toBe(9_500);
  });

  it('never counts a brokerage transfer in a category', () => {
    const kinds: (SpendingKind | undefined)[] = [undefined, 'moved', 'oneOff'];
    for (const kind of kinds) {
      const { of, usualMonth } = suggest({
        window: 12,
        sorted: kind
          ? Object.fromEntries(brokerage.map(({ id }) => [id, kind]))
          : {},
      });
      expect(of('investing')).toMatchObject({ amount: 0, basis: 'nothing' });
      expect(of('investing').oneOffs.map(({ id }) => id)).toEqual(
        brokerage.map(({ id }) => id),
      );
      expect(usualMonth).toBe(suggest({ window: 12 }).usualMonth);
    }
  });

  it('counts a transfer the person calls usual', () => {
    const { of } = suggest({
      window: 12,
      sorted: { [brokerage[0].id]: 'usual' },
    });
    expect(of('investing').usual?.average).toBe(Math.round(500_000 / 12));
  });

  it('keeps a high December usual unless it is sorted yearly', () => {
    const usual = suggest({ window: 12 }).of('gifts');
    expect(usual.usual).toMatchObject({ high: 56_000, median: 4_250 });
    expect(usual.bills).toEqual([]);

    const spread = suggest({
      window: 12,
      sorted: { [seasonalMonthId('gifts', '2025-12')]: 'yearly' },
    }).of('gifts');
    // The 520 December had above the others' 40 is spread over the year.
    expect(spread.bills).toMatchObject([{ amount: 52_000, everyMonths: 12 }]);
    expect(spread.usual).toMatchObject({ average: 4_208, high: 6_000 });
    expect(spread.months[0]).toMatchObject({
      month: '2025-12',
      spent: 56_000,
      leftOut: 52_000,
    });
    // 42.08 with a tenth more, to the next five, and 520 over twelve months.
    expect(spread.amount).toBe(5_000 + 4_400);
  });

  it('leaves out the repair when sorted as a one-off, and counts it as usual', () => {
    expect(
      suggest({ sorted: { [repair.id]: 'oneOff' } }).of('car'),
    ).toMatchObject({
      amount: 7_000,
      oneOffs: [{ id: repair.id, isCounted: false }],
    });
    const counted = suggest({ sorted: { [repair.id]: 'usual' } }).of('car');
    expect(counted.oneOffs).toMatchObject([{ id: repair.id, isCounted: true }]);
    expect(counted.usual?.average).toBe(6_000 + 14_000);
  });
});

describe('the window', () => {
  it.each([
    [3, MONTHS.slice(-3)],
    [6, MONTHS.slice(-6)],
    [12, MONTHS],
  ])('of %i months is what the usual month rests on', (window, months) => {
    const { coverage, of } = suggest({ window });
    expect(coverage.full).toEqual(months);
    expect(of('groceries').months.map(({ month }) => month)).toEqual(months);
  });

  it('can show all twelve months beside a shorter window', () => {
    const { coverage, months, of } = suggest({ window: 6, lookBack: 12 });
    expect(coverage.full).toHaveLength(6);
    expect(months.map(({ month }) => month)).toEqual([...MONTHS, '2026-12']);
    expect(of('car').months).toHaveLength(12);
    // Twelve months show the repair; the usual month still rests on six.
    expect(of('car').usual?.average).toBe(6_000);
  });
});

describe('groups outside the month', () => {
  it('get no suggestion, and their spending is in no month', () => {
    const outside = {
      id: 'outside',
      name: 'Outside the month',
      categories: [{ id: 'one-offs', name: 'One-offs', group: 'outside' }],
    };
    const { groups: found, months } = suggest({
      groups: [...groups, outside],
      transactions: [...year, tx('2026-10-05', 'one-offs', 2_000)],
      outsideGroups: new Set(['outside']),
    });
    expect(found.map(({ id }) => id)).toEqual(['living']);
    expect(months.find(({ month }) => month === '2026-10')?.spent).toBe(
      suggest().months.find(({ month }) => month === '2026-10')?.spent,
    );
  });
});

describe('new payments', () => {
  const tires = tx('2026-12-12', 'car', 900, {
    payee: 'tires',
    payeeName: 'Sample Tires',
  });
  const toBrokerage = tx('2026-12-10', 'investing', 5000, {
    payee: 'to-brokerage',
    transferId: 'other-side',
    isToOffBudget: true,
  });
  const find = (
    transactions: HistoryTransaction[],
    more: Partial<Parameters<typeof findNewPayments>[0]> = {},
  ) =>
    findNewPayments({
      groups,
      today: TODAY,
      unit: 100,
      transactions,
      olderAccounts: new Set(),
      sorted: {},
      dismissed: new Set(),
      ...more,
    });

  it("are this month's 900 in a 60-a-month category and money moved", () => {
    expect(find([...year, tires, toBrokerage])).toEqual([
      expect.objectContaining({
        transactionId: tires.id,
        amount: 90_000,
        suggested: 'oneOff',
        reason: { type: 'farAboveUsual', times: 15 },
      }),
      expect.objectContaining({
        transactionId: toBrokerage.id,
        suggested: 'moved',
        reason: { type: 'offBudgetTransfer' },
      }),
    ]);
  });

  it('are not asked about by setup, whose months are whole', () => {
    expect(findSortItems({ ...base, transactions: [...year, tires] })).toEqual(
      findSortItems(base),
    );
  });

  it("are of the last 30 days, last month's too", () => {
    const late = tx('2026-11-20', 'car', 900);
    const early = tx('2026-11-10', 'upkeep', 1500);
    expect(
      find([...year, late, early]).map(({ transactionId }) => transactionId),
    ).toEqual([late.id]);
  });

  it('are not usual, regular, scheduled or outside the month', () => {
    expect(
      find([
        ...year,
        tx('2026-12-01', 'rent', 1850, { payee: 'landlord' }),
        tx('2026-12-05', 'groceries', 150),
        tx('2026-12-12', 'car', 900, { schedule: 's' }),
      ]),
    ).toEqual([]);
    expect(
      find([...year, tires], { outsideGroups: new Set(['living']) }),
    ).toEqual([]);
  });

  it('are not a monthly bill that began lately', () => {
    const bill = (date: string) =>
      tx(date, 'upkeep', 1200, { payee: 'lender', payeeName: 'Sample Lender' });
    const before = year.filter(({ category }) => category !== 'upkeep');
    const first = bill('2026-11-03');
    expect(find([...before, first, bill('2026-12-03')])).toEqual([]);
  });

  it('say so when a category mostly has nothing', () => {
    const before = year.filter(({ category }) => category !== 'upkeep');
    expect(
      find([
        ...before,
        tx('2026-03-05', 'upkeep', 200),
        tx('2026-12-05', 'upkeep', 900),
      ]),
    ).toEqual([
      expect.objectContaining({
        amount: 90_000,
        reason: { type: 'farAboveUsual', times: null },
      }),
    ]);
  });

  it('leave the first payment of a category to setup', () => {
    const rest = year.filter(({ id }) => id !== taxes.id);
    expect(find([...rest, tx('2026-12-09', 'taxes', 900)])).toEqual([]);
  });

  it('are asked about once: not when answered or dismissed', () => {
    const all = [...year, tires];
    const kinds: SpendingKind[] = ['usual', 'yearly', 'oneOff', 'moved'];
    for (const kind of kinds) {
      expect(find(all, { sorted: { [tires.id]: kind } })).toEqual([]);
    }
    expect(find(all, { dismissed: new Set([tires.id]) })).toEqual([]);
  });

  it('need three full months to compare with', () => {
    const recent = year.filter(({ date }) => date >= '2026-10-01');
    expect(find([...recent, tires])).toEqual([]);
  });
});
