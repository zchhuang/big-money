import { describe, expect, it } from 'vitest';

import type {
  FinancialAccount,
  FinancialTransaction,
  Money,
  StoredFinancialTransaction,
} from './models';
import { buildLedgerProjection } from './projection';

const account: FinancialAccount = {
  id: 'bank',
  name: 'Fixture bank',
  type: 'bank',
  currency: { code: 'USD', scale: 2 },
  actualFileId: 'budget',
  actualAccountId: 'actual-bank',
  importStartDate: null,
  connections: [],
};
const value: FinancialTransaction = {
  id: 'purchase',
  source: { provider: 'fixture', connectionId: 'bank' },
  externalId: 'source-purchase',
  sourceAccountId: 'source-bank',
  accountId: account.id,
  version: 1,
  observedAt: '2026-11-12T12:00:00Z',
  date: '2026-11-11',
  amount: { code: 'USD', scale: 2, minor: '-1299' },
  description: 'Fixture purchase',
  status: 'posted',
  verification: 'verified',
  settlement: 'posted',
};
function record(
  patch: Partial<FinancialTransaction> = {},
  actualTransactionId: string | null = null,
  removalAcknowledged = false,
  removalExcluded = false,
): StoredFinancialTransaction {
  return {
    value: { ...value, ...patch },
    actualTransactionId,
    removalAcknowledged,
    removalExcluded,
  };
}
describe('pure ledger projection', () => {
  it('uses only supplied values, keeps inputs unchanged, and preserves user-owned fields', () => {
    const entries = [record()];
    const accounts = new Map([[account.id, account]]);
    const before = JSON.stringify([entries, [...accounts]]);
    const plan = buildLedgerProjection(entries, accounts, 'USD');
    expect(plan.upserts).toMatchObject([
      {
        canonicalId: 'purchase',
        transaction: {
          account: 'actual-bank',
          amount: -1299,
          imported_id: 'big-money:purchase',
        },
      },
    ]);
    expect(plan.upserts[0].transaction).not.toHaveProperty('category');
    expect(plan.upserts[0].transaction).not.toHaveProperty('notes');
    expect(JSON.stringify([entries, [...accounts]])).toBe(before);
    expect(buildLedgerProjection(entries, accounts, 'USD')).toEqual(plan);
  });
  it('plans pending transactions marked as pending, and posted ones as not', () => {
    const result = buildLedgerProjection(
      [
        record({ id: 'pending', status: 'pending', settlement: 'pending' }),
        record({ id: 'posted' }),
      ],
      new Map([[account.id, account]]),
      'USD',
    );
    expect(result.upserts.map(u => [u.canonicalId, u.transaction])).toEqual([
      [
        'pending',
        {
          account: 'actual-bank',
          date: '2026-11-11',
          amount: -1299,
          imported_id: 'big-money:pending',
          imported_payee: 'Fixture purchase',
          pending: true,
        },
      ],
      [
        'posted',
        {
          account: 'actual-bank',
          date: '2026-11-11',
          amount: -1299,
          imported_id: 'big-money:posted',
          imported_payee: 'Fixture purchase',
          pending: false,
        },
      ],
    ]);
    expect(result.excluded).toEqual([]);
  });
  it('lists every removal in a mapped account, written or not and acknowledged or not, and excludes unverified evidence', () => {
    const result = buildLedgerProjection(
      [
        record(
          { id: 'unverified', status: 'removed', verification: 'unverified' },
          'existing',
        ),
        record({ id: 'removed', status: 'removed' }, 'existing-removed'),
        // Written before an interrupted sync and never acknowledged.
        record({ id: 'unacknowledged', status: 'removed' }),
        record({ id: 'done', status: 'removed' }, 'existing-done', true),
        record({ id: 'unmapped', status: 'removed', accountId: 'unmapped' }),
      ],
      new Map([
        [account.id, account],
        ['unmapped', { ...account, id: 'unmapped', actualAccountId: null }],
      ]),
      'USD',
    );
    expect(result.excluded).toEqual([
      { canonicalId: 'unverified', reason: 'unverified' },
    ]);
    expect(result.deletions).toEqual([
      {
        canonicalId: 'removed',
        account: 'actual-bank',
        actualTransactionId: 'existing-removed',
        importedId: 'big-money:removed',
        removalAcknowledged: false,
      },
      {
        canonicalId: 'unacknowledged',
        account: 'actual-bank',
        actualTransactionId: null,
        importedId: 'big-money:unacknowledged',
        removalAcknowledged: false,
      },
      {
        canonicalId: 'done',
        account: 'actual-bank',
        actualTransactionId: 'existing-done',
        importedId: 'big-money:done',
        removalAcknowledged: true,
      },
    ]);
    expect(result.upserts).toEqual([]);
  });
  it('excludes incompatible money and unmapped accounts without silently rounding', () => {
    const entries = [
      record({ id: 'fx', amount: { code: 'EUR', scale: 2, minor: '100' } }),
      record({
        id: 'precision',
        amount: { code: 'USD', scale: 3, minor: '1231' },
      }),
      record({ id: 'unmapped', accountId: 'unmapped' }),
    ];
    const result = buildLedgerProjection(
      entries,
      new Map([
        [account.id, account],
        ['unmapped', { ...account, id: 'unmapped', actualAccountId: null }],
      ]),
      'USD',
    );
    expect(result.excluded.map(e => e.reason)).toEqual([
      'currency-mismatch',
      'amount-not-representable',
      'unmapped-account',
    ]);
  });
});

describe('opening balances and the bank balance', () => {
  const asOf = '2026-11-20T08:00:00Z';
  function balance(minor: string, patch: Partial<Money> = {}) {
    return { current: { code: 'USD', scale: 2, minor, ...patch }, asOf };
  }

  it('opens at the bank balance minus the posted rows it imports, on the start date', () => {
    const plan = buildLedgerProjection(
      [
        record({ id: 'rent', amount: { ...value.amount, minor: '-150000' } }),
        record({ id: 'pay', amount: { ...value.amount, minor: '200000' } }),
        // Pending rows are not in the bank's current balance.
        record({ id: 'held', status: 'pending', settlement: 'pending' }),
        record({ id: 'gone', status: 'removed' }),
      ],
      new Map([[account.id, { ...account, importStartDate: '2026-11-01' }]]),
      'USD',
      new Map([[account.id, balance('100000')]]),
    );
    expect(plan.openings).toEqual([
      {
        financialAccountId: 'bank',
        actualTransactionId: null,
        transaction: {
          account: 'actual-bank',
          date: '2026-11-01',
          amount: 50000,
          imported_id: 'big-money:opening:bank',
          imported_payee: 'Starting Balance',
          pending: false,
        },
      },
    ]);
    expect(plan.balances).toEqual([
      {
        account: 'actual-bank',
        bankBalance: 100000,
        asOf,
        unavailable: [],
      },
    ]);
  });

  it('dates the opening no later than any row it imports', () => {
    const accounts = new Map([[account.id, account]]);
    const all = buildLedgerProjection(
      [record({ id: 'a', date: '2026-10-05' }), record({ id: 'b' })],
      accounts,
      'USD',
      new Map([[account.id, balance('0')]]),
    );
    expect(all.openings?.[0].transaction).toMatchObject({
      date: '2026-10-05',
      amount: 2598,
    });
    // A row written before a later start date still follows the bank, so
    // the opening sits before it.
    const later = buildLedgerProjection(
      [record({ id: 'a', date: '2026-10-05' }, 'row-a')],
      new Map([[account.id, { ...account, importStartDate: '2026-11-01' }]]),
      'USD',
      new Map([[account.id, balance('0')]]),
    );
    expect(later.openings?.[0].transaction.date).toBe('2026-10-05');
    // Nothing imported and all history: the day of the balance.
    const empty = buildLedgerProjection(
      [],
      accounts,
      'USD',
      new Map([[account.id, balance('4200')]]),
    );
    expect(empty.openings?.[0].transaction).toMatchObject({
      date: '2026-11-20',
      amount: 4200,
    });
  });

  it('adds up every bank account that feeds one budget account, each with its own opening', () => {
    const savings: FinancialAccount = {
      ...account,
      id: 'savings',
      importStartDate: '2026-11-15',
    };
    const plan = buildLedgerProjection(
      [record({ id: 'move', accountId: 'savings', date: '2026-11-16' })],
      new Map([
        [account.id, account],
        [savings.id, savings],
      ]),
      'USD',
      new Map([
        [account.id, { current: balance('1000').current, asOf }],
        [
          savings.id,
          { current: balance('5000').current, asOf: '2026-11-19T00:00:00Z' },
        ],
      ]),
    );
    expect(
      plan.openings?.map(o => [o.financialAccountId, o.transaction.amount]),
    ).toEqual([
      ['bank', 1000],
      ['savings', 6299],
    ]);
    expect(plan.balances).toEqual([
      {
        account: 'actual-bank',
        bankBalance: 6000,
        asOf: '2026-11-19T00:00:00Z',
        unavailable: [],
      },
    ]);
  });

  it('reports why a budget account has no bank balance, and writes no opening for it', () => {
    const accounts = new Map<string, FinancialAccount>([
      [account.id, account],
      ['eur', { ...account, id: 'eur', actualAccountId: 'actual-eur' }],
      [
        'broker',
        {
          ...account,
          id: 'broker',
          type: 'investment',
          actualAccountId: 'actual-broker',
        },
      ],
      ['unmapped', { ...account, id: 'unmapped', actualAccountId: null }],
    ]);
    const plan = buildLedgerProjection(
      [],
      accounts,
      'USD',
      new Map([
        ['eur', balance('100', { code: 'EUR' })],
        ['broker', balance('100')],
        ['unmapped', balance('100')],
      ]),
    );
    expect(plan.openings).toEqual([]);
    expect(plan.balances).toEqual([
      {
        account: 'actual-bank',
        bankBalance: null,
        asOf: null,
        unavailable: [
          { financialAccountId: 'bank', reason: 'balance-unknown' },
        ],
      },
      {
        account: 'actual-broker',
        bankBalance: null,
        asOf: null,
        unavailable: [
          // Valued from its holdings, never from the broker's balance: with
          // no holdings it has no balance (W5.1 M2).
          { financialAccountId: 'broker', reason: 'balance-unknown' },
        ],
      },
      {
        account: 'actual-eur',
        bankBalance: null,
        asOf: null,
        unavailable: [
          { financialAccountId: 'eur', reason: 'currency-mismatch' },
        ],
      },
    ]);
  });
});
