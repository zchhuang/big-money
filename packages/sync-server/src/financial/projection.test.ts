import { describe, expect, it } from 'vitest';

import type {
  FinancialAccount,
  FinancialTransaction,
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
        actualTransactionId: 'existing-removed',
        importedId: 'big-money:removed',
        removalAcknowledged: false,
      },
      {
        canonicalId: 'unacknowledged',
        actualTransactionId: null,
        importedId: 'big-money:unacknowledged',
        removalAcknowledged: false,
      },
      {
        canonicalId: 'done',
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
