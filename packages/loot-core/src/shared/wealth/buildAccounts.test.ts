import { describe, expect, it } from 'vitest';

import type {
  AccountEntity,
  BankConnectionEntity,
  FinancialAccountListEntity,
} from '#types/models';

import { buildAccounts, countUnmapped } from './buildAccounts';
import { buildSeries, summarizeClasses, summarizeTotal } from './wealthModel';
import type { WealthLedger, WealthSources } from './wealthSources';

// Invented accounts. `linked` ones are filled by a bank account.
function budgetAccount(
  id: string,
  patch: Partial<AccountEntity> = {},
): AccountEntity {
  return {
    id,
    name: id,
    offbudget: 0,
    closed: 0,
    sort_order: 0,
    last_reconciled: null,
    tombstone: 0,
    account_id: null,
    bank: null,
    bankName: null,
    bankId: null,
    mask: null,
    official_name: null,
    balance_current: null,
    balance_available: null,
    balance_limit: null,
    account_sync_source: null,
    last_sync: null,
    ...patch,
  } as AccountEntity;
}

/** A balance check: the bank's figure, and how far the rows are from it. */
function check(
  bankBalance: number,
  difference: number,
  asOf = '2026-12-15T12:00:00Z',
): NonNullable<WealthLedger['checks'][string]> {
  return {
    asOf,
    bankBalance,
    difference,
    pending: 0,
    openingWaiting: false,
    valuationWaiting: false,
  };
}

function linkedTo(
  actualAccountId: string | null,
  type: FinancialAccountListEntity['type'],
): FinancialAccountListEntity {
  return {
    id: `bank-${actualAccountId}`,
    name: 'Fixture',
    type,
    currency: { code: 'USD', scale: 2 },
    actualFileId: null,
    actualAccountId,
    importStartDate: null,
    connections: [],
    holdings: null,
    collections: [],
  };
}

const TODAY = '2026-12-15';
const ledger: WealthLedger = {
  totals: [],
  startingRows: [],
  transfers: [],
  sourceRows: [],
  checks: {},
  today: TODAY,
};
const noSources: WealthSources = {
  accounts: [],
  connections: [],
  portfolio: null,
  failures: [],
};

function build(
  account: AccountEntity,
  {
    sources = noSources,
    ...rows
  }: Partial<WealthLedger> & { sources?: WealthSources } = {},
) {
  return buildAccounts({
    accounts: [account],
    ledger: { ...ledger, ...rows },
    sources,
    choices: {},
  })[0];
}

describe('buildAccounts', () => {
  const sources = (type: FinancialAccountListEntity['type']) => ({
    ...noSources,
    accounts: [linkedTo('a', type)],
  });

  it('says unknown, not zero, for a connected account nothing was read for', () => {
    expect(
      build(budgetAccount('a'), { sources: sources('investment') }).balance,
    ).toBeNull();
    // Kept by hand, no rows is an empty account.
    expect(build(budgetAccount('a')).balance).toBe(0);
  });

  it('says unknown when rows came but not what the account held before them', () => {
    const rows = { totals: [{ account: 'a', date: '2026-12-01', amount: -9 }] };
    expect(
      build(budgetAccount('a'), { ...rows, sources: sources('bank') }).balance,
    ).toBeNull();
    // The bank's own figure says there was nothing before them.
    expect(
      build(budgetAccount('a'), {
        ...rows,
        sources: sources('bank'),
        checks: { a: check(-9, 0) },
      }).balance,
    ).toBe(-9);
  });

  describe('when the rows and the bank disagree', () => {
    const item = { provider: 'plaid', connectionId: 'item-1' } as const;
    const through = (
      state: BankConnectionEntity['health']['state'] | null,
    ) => ({
      ...noSources,
      accounts: [{ ...linkedTo('a', 'credit_card'), connections: [item] }],
      // Null: the connection ended, and its account is still mapped.
      connections:
        state === null
          ? []
          : [{ ...item, health: { state } } as BankConnectionEntity],
    });
    const spent = { account: 'a', date: '2026-12-05', amount: -300 };
    const start = { account: 'a', date: '2026-10-01', amount: -1_000 };
    const withStart = { totals: [start, spent], startingRows: [start] };

    it('counts a payment the bank has not seen yet, on its own day', () => {
      const day = '2026-12-14';
      const [checking, card] = buildAccounts({
        accounts: [budgetAccount('b'), budgetAccount('a')],
        ledger: {
          ...ledger,
          totals: [
            { account: 'b', date: '2026-10-01', amount: 5_000 },
            { account: 'b', date: day, amount: -500 },
            start,
            { account: 'a', date: day, amount: 500 },
          ],
          startingRows: [
            { account: 'b', date: '2026-10-01', amount: 5_000 },
            start,
          ],
          checks: { a: check(-1_000, 500) },
        },
        sources: through('healthy'),
        choices: {},
      });
      expect(card.disagreement).toMatchObject({
        here: -500,
        bank: -1_000,
        counts: 'here',
      });
      const { points } = buildSeries(
        [checking, card],
        '2026-10-01',
        ledger.today,
      );
      // Paying a card moves nothing, on no day.
      expect(new Set(points.map(({ value }) => value))).toEqual(
        new Set([4_000]),
      );
    });

    it('counts a row made by hand after the connection ended', () => {
      const account = build(budgetAccount('a'), {
        ...withStart,
        sources: through(null),
        checks: { a: check(-1_000, -300, '2026-11-20T12:00:00Z') },
      });
      expect(account).toMatchObject({
        balance: -1_300,
        disagreement: { bank: -1_000, readOn: '2026-11-20', counts: 'here' },
      });
      const total = summarizeTotal([account], '2026-11-30', TODAY);
      expect([total.balance.value, total.change.value]).toEqual([-1_300, -300]);
    });

    it('counts a current reading from its day on when nothing else says', () => {
      const account = build(budgetAccount('a'), {
        totals: [spent],
        sources: through('healthy'),
        checks: { a: check(-900, 600, '2026-12-14T12:00:00Z') },
      });
      expect(account).toMatchObject({
        balance: -900,
        knownFrom: '2026-12-14',
        disagreement: { counts: 'bank' },
      });
      const { points } = buildSeries([account], '2026-12-13', ledger.today);
      expect(points).toEqual([
        { date: '2026-12-13', value: 0, isPartial: true, change: null },
        { date: '2026-12-14', value: -900, isPartial: false, change: 0 },
        { date: '2026-12-15', value: -900, isPartial: false, change: 0 },
      ]);
      // Its arrival is no loss, and what moved before it nobody knows.
      expect(summarizeTotal([account], '2026-11-30', TODAY).change).toEqual({
        value: null,
        unknown: 1,
      });
    });

    it.each([
      ['the reading is old', 'healthy', '2026-12-05T12:00:00Z'],
      ['the connection ended', null, '2026-12-14T12:00:00Z'],
      ['the connection stopped', 'action_needed', '2026-12-14T12:00:00Z'],
    ] as const)('is unknown without a start when %s', (_, state, asOf) => {
      expect(
        build(budgetAccount('a'), {
          totals: [spent],
          sources: through(state),
          checks: { a: check(-900, 600, asOf) },
        }),
      ).toMatchObject({ balance: null, disagreement: { counts: null } });
    });

    it('does not flag rows on their way from another device', () => {
      expect(
        build(budgetAccount('a'), {
          ...withStart,
          sources: through('healthy'),
          checks: { a: { ...check(-900, -400), valuationWaiting: true } },
        }),
      ).toMatchObject({ balance: -1_300, disagreement: null });
    });

    it('takes pending rows for no disagreement', () => {
      expect(
        build(budgetAccount('a'), {
          ...withStart,
          sources: through('healthy'),
          checks: { a: { ...check(-1_000, 0), pending: -300 } },
        }),
      ).toMatchObject({ balance: -1_300, disagreement: null });
    });
  });

  it('knows only what was never near a bank when the list cannot be read', () => {
    const start = [{ account: 'a', date: '2026-12-01', amount: 900 }];
    const unread = { ...noSources, accounts: null };
    const rows = { totals: start, startingRows: start, sources: unread };
    const of = (more: Partial<WealthLedger>) =>
      build(budgetAccount('a'), { ...rows, ...more });
    expect(of({})).toMatchObject({ balance: 900, isLinked: null });
    expect(of({ checks: { a: check(900, 0) } }).balance).toBeNull();
    const imported_id = 'big-money:opening:bank-a';
    expect(
      of({ sourceRows: [{ ...start[0], imported_id }] }).balance,
    ).toBeNull();
    expect(of({ totals: [], startingRows: [] }).balance).toBeNull();
  });

  it('keeps an overdrawn checking account in cash', () => {
    const start = [{ account: 'a', date: '2026-12-01', amount: 100 }];
    expect(
      build(budgetAccount('a'), {
        totals: [...start, { account: 'a', date: '2026-12-05', amount: -150 }],
        startingRows: start,
      }),
    ).toMatchObject({ class: 'cash', balance: -50 });
  });

  it('takes only the first starting rows as the start', () => {
    const marked = [
      { account: 'a', date: '2026-10-01', amount: -500 },
      { account: 'a', date: '2026-11-01', amount: 20 },
    ];
    const account = build(budgetAccount('a', { offbudget: 1 }), {
      totals: marked,
      startingRows: marked,
    });
    expect(account).toMatchObject({
      balance: -480,
      openedOn: '2026-10-01',
      class: 'loan',
      lastChangedOn: '2026-11-01',
    });
    expect(account.days.map(day => day.opening)).toEqual([-500, 0]);
  });

  it('knows the past of a connected loan only once it has rows of its own', () => {
    const start = [{ account: 'a', date: '2026-10-01', amount: -500 }];
    const payment = { account: 'a', date: '2026-11-01', amount: 20 };
    const loan = (totals: WealthLedger['totals']) =>
      build(budgetAccount('a', { offbudget: 1 }), {
        totals,
        startingRows: start,
        sources: sources('loan'),
      });
    expect(loan(start).hasHistory).toBe(false);
    expect(loan(start).balance).toBe(-500);
    expect(loan([...start, payment]).hasHistory).toBe(true);
  });
});

describe('a bank account linked again', () => {
  // A loan of 5,000.00, disconnected on 4,800.00 and linked again into a new
  // account. Its server accounts are `old` and `new`.
  const live = { provider: 'plaid', connectionId: 'item-2' } as const;
  function loan(
    id: string,
    actualAccountId: string | null,
    connectionId: string,
    verdict: Pick<
      FinancialAccountListEntity,
      'supersededBy' | 'maybeSameAs'
    > = {},
  ): FinancialAccountListEntity {
    return {
      ...linkedTo(actualAccountId, 'loan'),
      id,
      connections: [{ provider: 'plaid', connectionId }],
      ...verdict,
    };
  }
  const connection = {
    ...live,
    institution: { id: null, name: 'Fixture Bank' },
    refreshEveryMs: null,
    health: {} as BankConnectionEntity['health'],
    history: null,
    investments: null,
  } satisfies BankConnectionEntity;
  const starts = [
    { account: 'a', date: '2026-08-01', amount: -500_000 },
    { account: 'b', date: '2026-11-01', amount: -470_000 },
  ];
  const rows: WealthLedger = {
    ...ledger,
    totals: [
      ...starts,
      { account: 'a', date: '2026-09-01', amount: 20_000 },
      // Still arriving on the old account after the new one started.
      { account: 'a', date: '2026-11-15', amount: 5_000 },
      { account: 'b', date: '2026-12-01', amount: 10_000 },
    ],
    startingRows: starts,
    sourceRows: [
      { ...starts[0], imported_id: 'big-money:opening:old' },
      { ...starts[1], imported_id: 'big-money:opening:new' },
    ],
  };
  function wealth(
    old: FinancialAccountListEntity,
    next = loan('new', 'b', 'item-2'),
  ) {
    return buildAccounts({
      accounts: [
        budgetAccount('a', { offbudget: 1 }),
        budgetAccount('b', { offbudget: 1 }),
      ],
      ledger: rows,
      sources: {
        accounts: [old, next],
        connections: [connection],
        portfolio: null,
        failures: [],
      },
      choices: {},
    });
  }

  it.each([
    ['still mapped', 'a'],
    ['unmapped, its rows left behind', null],
  ])('counts a re-linked loan once, the old one %s', (_, mappedTo) => {
    const accounts = wealth(
      loan('old', mappedTo, 'item-1', { supersededBy: 'new' }),
    );

    const total = summarizeTotal(accounts, '2026-10-31', TODAY);
    expect(total.balance).toEqual({ value: -460_000, unknown: 0 });
    // Handing over is not a change: only the new link's payment is.
    expect(total.change).toEqual({ value: 10_000, unknown: 0 });

    const { points, joins } = buildSeries(accounts, '2026-08-01', '2026-12-15');
    const on = (date: string) =>
      points.find(point => point.date === date)?.value;
    expect(on('2026-10-31')).toBe(-480_000);
    expect(on('2026-11-01')).toBe(-470_000);
    expect(on('2026-11-15')).toBe(-470_000);
    expect(on('2026-12-15')).toBe(-460_000);
    // It was there all along, so the line is whole and nothing joined.
    expect(points.some(point => point.isPartial)).toBe(false);
    expect(joins).toEqual([]);

    const [loans] = summarizeClasses(accounts, ['loan'], '2026-10-31', TODAY);
    expect(loans.accounts.map(account => account.id)).toEqual(['b']);
    expect(accounts[0].continuedBy?.id).toBe('b');
  });

  it('counts both, marked to check, when the server is not certain', () => {
    const accounts = wealth(
      loan('old', null, 'item-1', { maybeSameAs: ['new'] }),
      loan('new', 'b', 'item-2', { maybeSameAs: ['old'] }),
    );
    expect(summarizeTotal(accounts, '2026-10-31', TODAY).balance.value).toBe(
      -475_000 - 460_000,
    );
    expect(accounts.map(account => account.maybeSameAs)).toEqual([
      ['b'],
      ['a'],
    ]);
    expect(accounts.every(account => account.continuedBy === null)).toBe(true);
  });

  it('keeps two accounts the server says nothing about', () => {
    const accounts = wealth(loan('old', 'a', 'item-1'));
    expect(summarizeTotal(accounts, '2026-10-31', TODAY).balance.value).toBe(
      -475_000 - 460_000,
    );
    expect(accounts.flatMap(account => account.maybeSameAs)).toEqual([]);
  });

  it('does not list the new link as left out while the old one counts', () => {
    const sources = (supersededBy: string | null) => ({
      accounts: [
        loan('old', 'a', 'item-1', { supersededBy }),
        loan('new', null, 'item-2'),
      ],
      connections: [connection],
      portfolio: null,
      failures: [],
    });
    expect(countUnmapped(sources('new'))).toBe(0);
    expect(countUnmapped(sources(null))).toBe(1);
  });
});

describe('countUnmapped', () => {
  const item = { provider: 'plaid', connectionId: 'item-1' } as const;

  it('counts only connected accounts with no place in this budget', () => {
    expect(
      countUnmapped({
        ...noSources,
        accounts: [
          linkedTo('a', 'bank'),
          { ...linkedTo(null, 'loan'), connections: [item] },
          // Not from Plaid, so not on the list of connections.
          {
            ...linkedTo(null, 'investment'),
            connections: [{ provider: 'fixture', connectionId: 'x' }],
          },
          // Disconnected: nothing to add.
          linkedTo(null, 'bank'),
        ],
        connections: [{ ...item } as BankConnectionEntity],
      }),
    ).toBe(2);
    expect(countUnmapped({ ...noSources, accounts: null })).toBe(0);
  });
});
