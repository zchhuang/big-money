import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { runSourceIngestion } from './ingestion';
import type { SourceAdapter, SourceBatch, SourceTransaction } from './models';
import { applyFinancialSchema } from './schema';
import { createFinancialStore } from './store';

const currency = { code: 'USD', scale: 2 };
const source = { provider: 'fixture-wallet', connectionId: 'wallet-1' };
let db: Database.Database;
let store: ReturnType<typeof createFinancialStore>;

function transaction(
  patch: Partial<SourceTransaction> = {},
): SourceTransaction {
  return {
    externalId: 'payment-1',
    sourceAccountId: 'wallet-account',
    date: '2026-11-11',
    amount: { ...currency, minor: '-1299' },
    description: 'Fixture payee',
    status: 'posted',
    verification: 'verified',
    raw: { fixture: true },
    ...patch,
  };
}
function batch(patch: Partial<SourceBatch> = {}): SourceBatch {
  return {
    source,
    version: 1,
    observedAt: '2026-11-12T12:00:00Z',
    accounts: [
      {
        externalId: 'wallet-account',
        definition: { name: 'Fixture wallet', type: 'wallet', currency },
      },
    ],
    transactions: [transaction()],
    coverage: { kind: 'full' },
    rejected: [],
    ...patch,
  };
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a');
  applyFinancialSchema(db);
  store = createFinancialStore(db, createVault(randomBytes(32)), 'profile-a');
});
afterEach(() => db.close());

describe('source batch ingestion', () => {
  it('registers accounts and creates canonical transactions from a batch', () => {
    const summary = store.ingestBatch(batch());
    expect(summary).toMatchObject({
      source,
      version: 1,
      accounts: 1,
      created: 1,
      updated: 0,
      unchanged: 0,
      removed: 0,
    });
    const [saved] = store.transactions();
    expect(saved).toMatchObject({
      externalId: 'payment-1',
      status: 'posted',
      amount: { minor: '-1299' },
      version: 1,
    });
    expect(store.account(saved.accountId).type).toBe('wallet');
  });

  it('changes nothing when the same state is read again, even at a later version', () => {
    store.ingestBatch(batch());
    const again = store.ingestBatch(batch());
    const later = store.ingestBatch(
      batch({ version: 2, observedAt: '2026-11-13T12:00:00Z' }),
    );
    expect(again).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
    expect(later).toMatchObject({ created: 0, updated: 0, unchanged: 1 });
    expect(store.transactions()).toHaveLength(1);
    expect(store.history(source, 'payment-1')).toHaveLength(1);
  });

  it('updates a transaction whose source content changed', () => {
    store.ingestBatch(batch());
    const summary = store.ingestBatch(
      batch({
        version: 2,
        transactions: [
          transaction({ amount: { ...currency, minor: '-1500' } }),
        ],
      }),
    );
    expect(summary).toMatchObject({ created: 0, updated: 1 });
    expect(store.transactions()[0].amount.minor).toBe('-1500');
  });

  it('marks a transaction removed when a complete batch no longer holds it', () => {
    store.ingestBatch(
      batch({
        transactions: [transaction(), transaction({ externalId: 'payment-2' })],
      }),
    );
    const summary = store.ingestBatch(batch({ version: 2 }));
    expect(summary).toMatchObject({ removed: 1, unchanged: 1 });
    const statuses = Object.fromEntries(
      store.transactions().map(tx => [tx.externalId, tx.status]),
    );
    expect(statuses).toEqual({
      'payment-1': 'posted',
      'payment-2': 'removed',
    });
    // Reading the same state again does not remove it a second time.
    expect(store.ingestBatch(batch({ version: 3 })).removed).toBe(0);
  });

  it('keeps absent transactions for a partial batch and honors explicit removals', () => {
    store.ingestBatch(
      batch({
        transactions: [transaction(), transaction({ externalId: 'payment-2' })],
      }),
    );
    const partial = store.ingestBatch(
      batch({
        version: 2,
        coverage: { kind: 'partial', removed: [] },
        transactions: [],
      }),
    );
    expect(partial.removed).toBe(0);
    const explicit = store.ingestBatch(
      batch({
        version: 3,
        coverage: { kind: 'partial', removed: ['payment-2', 'never-seen'] },
        transactions: [],
      }),
    );
    expect(explicit.removed).toBe(1);
    expect(
      store.transactions().find(tx => tx.externalId === 'payment-2')?.status,
    ).toBe('removed');
  });

  it('never removes a known transaction that a full batch reports as rejected', () => {
    store.ingestBatch(batch());
    const summary = store.ingestBatch(
      batch({
        version: 2,
        transactions: [],
        rejected: [
          { kind: 'transaction', externalId: 'payment-1', reason: 'adapter' },
        ],
      }),
    );
    expect(summary.removed).toBe(0);
    expect(store.transactions()[0].status).toBe('posted');
  });

  it('records a repeated pending record once after it has posted', () => {
    const pending = transaction({ externalId: 'pending-1', status: 'pending' });
    const posted = transaction({
      externalId: 'posted-1',
      replacesExternalId: 'pending-1',
    });
    store.ingestBatch(batch({ transactions: [pending] }));
    store.ingestBatch(batch({ version: 2, transactions: [pending, posted] }));
    const later = store.ingestBatch(
      batch({ version: 3, transactions: [pending, posted] }),
    );
    expect(later).toMatchObject({ unchanged: 2, ignored: 0, removed: 0 });
    expect(store.history(source, 'pending-1')).toHaveLength(1);
    expect(store.transactions()).toMatchObject([
      { externalId: 'posted-1', status: 'posted' },
    ]);
  });

  it('keeps one transaction when a pending charge posts under a new source ID', () => {
    store.ingestBatch(
      batch({
        transactions: [
          transaction({ externalId: 'pending-1', status: 'pending' }),
        ],
      }),
    );
    const summary = store.ingestBatch(
      batch({
        version: 2,
        transactions: [
          transaction({
            externalId: 'posted-1',
            replacesExternalId: 'pending-1',
          }),
        ],
      }),
    );
    expect(summary).toMatchObject({ updated: 1, removed: 0, created: 0 });
    expect(store.transactions()).toMatchObject([
      { externalId: 'posted-1', status: 'posted', settlement: 'posted' },
    ]);
  });

  it('reports transactions it cannot place and still ingests the rest', () => {
    const summary = store.ingestBatch(
      batch({
        accounts: [
          ...batch().accounts,
          {
            externalId: 'brokerage',
            definition: { name: 'Brokerage', type: 'investment', currency },
          },
        ],
        transactions: [
          transaction(),
          transaction({ externalId: 'orphan', sourceAccountId: 'unknown' }),
          transaction({ externalId: 'trade', sourceAccountId: 'brokerage' }),
        ],
        rejected: [
          { kind: 'account', externalId: 'euro', reason: 'from-adapter' },
        ],
      }),
    );
    expect(summary.created).toBe(1);
    expect(summary.rejected).toEqual([
      { kind: 'account', externalId: 'euro', reason: 'from-adapter' },
      {
        kind: 'transaction',
        externalId: 'orphan',
        reason: 'financial-source-account-unavailable',
      },
      {
        kind: 'transaction',
        externalId: 'trade',
        reason: 'financial-investment-requires-product-model',
      },
    ]);
  });

  it('keeps a counterparty, and rejects one that names nobody', () => {
    const named = { name: 'Fixture Shop', kind: 'merchant', entityId: 'e-1' };
    const summary = store.ingestBatch(
      batch({
        transactions: [
          transaction({
            counterparty: { name: 'Test Person', kind: 'person' },
          }),
          transaction({ externalId: 'refund-1', counterparty: named as never }),
          transaction({
            externalId: 'blank',
            counterparty: { name: ' ', kind: 'person' },
          }),
          transaction({
            externalId: 'unknown-kind',
            counterparty: { name: 'Fixture', kind: 'bank' as never },
          }),
          transaction({
            externalId: 'empty-entity',
            counterparty: { name: 'Fixture', kind: 'merchant', entityId: '' },
          }),
        ],
      }),
    );
    expect(summary.rejected).toEqual(
      ['blank', 'unknown-kind', 'empty-entity'].map(externalId => ({
        kind: 'transaction',
        externalId,
        reason: 'invalid-financial-counterparty',
      })),
    );
    expect(
      Object.fromEntries(
        store.transactions().map(t => [t.externalId, t.counterparty]),
      ),
    ).toEqual({
      'payment-1': { name: 'Test Person', kind: 'person' },
      'refund-1': named,
    });
  });

  it('runs every batch of any adapter and reports a failed one beside the rest', () => {
    const adapter: SourceAdapter = {
      read: () => [
        batch(),
        batch({ source: { provider: '', connectionId: 'invalid' } }),
        batch({
          source: { provider: 'fixture-wallet', connectionId: 'wallet-2' },
        }),
      ],
    };
    const results = runSourceIngestion(store, adapter);
    expect(results).toMatchObject([
      { status: 'ok', created: 1 },
      {
        status: 'failed',
        source: { connectionId: 'invalid' },
        reason: 'invalid-financial-identifier',
      },
      { status: 'ok', created: 1 },
    ]);
    expect(store.transactions()).toHaveLength(2);
  });

  it.each([
    ['a negative version', { version: -1 }, 'invalid-financial-version'],
    [
      'an observation time without a zone',
      { observedAt: '2026-11-12T12:00:00' },
      'invalid-financial-timestamp',
    ],
  ])('fails a batch with %s whole, writing nothing', (_case, patch, reason) => {
    expect(() => store.ingestBatch(batch(patch))).toThrow(reason);
    expect(
      db.prepare('SELECT COUNT(*) AS count FROM financial_accounts').get(),
    ).toEqual({ count: 0 });
    expect(store.transactions()).toEqual([]);
  });

  it('reports an adapter that cannot read without writing anything', () => {
    const adapter: SourceAdapter = {
      read: () => {
        throw new Error('vault unavailable');
      },
    };
    expect(runSourceIngestion(store, adapter)).toEqual([
      { status: 'failed', source: null, reason: 'financial-ingestion-failed' },
    ]);
    expect(store.transactions()).toHaveLength(0);
  });
});

describe('bank balances in a batch', () => {
  function withBalance(
    balance: SourceBatch['accounts'][number]['balance'],
    patch: Partial<SourceBatch> = {},
  ) {
    return batch({
      accounts: [
        {
          externalId: 'wallet-account',
          definition: { name: 'Fixture wallet', type: 'wallet', currency },
          balance,
        },
      ],
      ...patch,
    });
  }
  const current = { ...currency, minor: '50000' };

  it('keeps the latest balance each source reports, and never an older one', () => {
    store.ingestBatch(
      withBalance({ current, asOf: '2026-11-12T08:00:00Z' }, { version: 2 }),
    );
    store.ingestBatch(
      withBalance(
        { current: { ...current, minor: '1' }, asOf: '2026-11-01T00:00:00Z' },
        { version: 1 },
      ),
    );
    const [saved] = store.balances();
    expect(saved).toEqual({
      accountId: store.accounts()[0].id,
      source,
      current,
      asOf: '2026-11-12T08:00:00Z',
      // The batch that read it, not the older one sent after.
      version: 2,
    });
    expect(
      db.prepare('SELECT payload FROM financial_account_balances').get(),
    ).not.toMatchObject({ payload: expect.stringContaining('50000') });
  });

  it('forgets a balance the source no longer reports, and keeps it when the source says nothing', () => {
    store.ingestBatch(withBalance({ current, asOf: '2026-11-12T08:00:00Z' }));
    store.ingestBatch(withBalance(undefined, { version: 2 }));
    expect(store.balances()).toHaveLength(1);
    store.ingestBatch(withBalance(null, { version: 3 }));
    expect(store.balances()).toEqual([]);
  });

  it('rejects a balance it cannot trust without rejecting the account or its transactions', () => {
    const summary = store.ingestBatch(
      withBalance({
        current: { code: 'EUR', scale: 2, minor: '100' },
        asOf: '2026-11-12T08:00:00Z',
      }),
    );
    expect(summary).toMatchObject({ accounts: 1, created: 1 });
    expect(summary.rejected).toEqual([
      {
        kind: 'balance',
        externalId: 'wallet-account',
        reason: 'financial-account-currency-mismatch',
      },
    ]);
    expect(store.balances()).toEqual([]);
    for (const asOf of ['yesterday', '']) {
      expect(
        store.ingestBatch(withBalance({ current, asOf }, { version: 2 }))
          .rejected,
      ).toMatchObject([
        { kind: 'balance', reason: 'invalid-financial-timestamp' },
      ]);
    }
  });

  it('plans an opening row from the balance once the account is mapped', () => {
    db.prepare(
      "INSERT INTO files(id, owner) VALUES ('budget-a', 'user-a')",
    ).run();
    store.ingestBatch(withBalance({ current, asOf: '2026-11-12T08:00:00Z' }));
    const [acct] = store.accounts();
    expect(store.projection('budget-a', 'USD').openings).toEqual([]);
    store.mapAccount(acct.id, 'budget-a', 'actual-wallet', null);
    const plan = store.projection('budget-a', 'USD');
    expect(plan.openings).toMatchObject([
      {
        financialAccountId: acct.id,
        transaction: { account: 'actual-wallet', amount: 51299 },
      },
    ]);
    expect(plan.balances).toMatchObject([
      { account: 'actual-wallet', bankBalance: 50000 },
    ]);
  });
});

describe('acknowledged opening rows', () => {
  const current = { ...currency, minor: '50000' };
  function mapped(budget = 'budget-a') {
    db.prepare('INSERT OR IGNORE INTO files(id, owner) VALUES (?, ?)').run(
      budget,
      'user-a',
    );
    store.ingestBatch(
      batch({
        accounts: [
          {
            externalId: 'wallet-account',
            definition: { name: 'Fixture wallet', type: 'wallet', currency },
            balance: { current, asOf: '2026-11-12T08:00:00Z' },
          },
        ],
      }),
    );
    const [acct] = store.accounts();
    store.mapAccount(acct.id, budget, 'actual-wallet', null);
    return acct.id;
  }
  function openingRow(budget = 'budget-a') {
    return store.projection(budget, 'USD').openings?.[0]?.actualTransactionId;
  }

  it('plans the opening with the budget row the app wrote for it, per budget', () => {
    const id = mapped();
    mapped('budget-b');
    expect(openingRow()).toBeNull();

    const ack = { financialAccountId: id, actualTransactionId: 'row-open' };
    store.acknowledgeLedger('budget-a', {
      transactions: [],
      removals: [],
      openings: [ack],
    });
    // Repeating it is harmless.
    store.acknowledgeLedger('budget-a', {
      transactions: [],
      removals: [],
      openings: [ack],
    });

    expect(openingRow()).toBe('row-open');
    expect(openingRow('budget-b')).toBeNull();
  });

  it('refuses a second row for an opening, a row already used, and an account not mapped here, recording nothing', () => {
    const id = mapped();
    const [tx] = store.transactions();
    store.acknowledgeLedger('budget-a', {
      transactions: [{ canonicalId: tx.id, actualTransactionId: 'row-tx' }],
      removals: [],
      openings: [{ financialAccountId: id, actualTransactionId: 'row-open' }],
    });
    for (const [openings, reason] of [
      [
        [{ financialAccountId: id, actualTransactionId: 'row-other' }],
        'financial-transaction-already-mapped',
      ],
      [
        [{ financialAccountId: id, actualTransactionId: 'row-tx' }],
        'financial-transaction-already-mapped',
      ],
      [
        [{ financialAccountId: 'unknown', actualTransactionId: 'row-x' }],
        'financial-account-not-found',
      ],
    ] as const) {
      expect(() =>
        store.acknowledgeLedger('budget-a', {
          transactions: [],
          removals: [],
          openings: [...openings],
        }),
      ).toThrow(reason);
    }
    store.unmapAccount(id, 'budget-a');
    expect(() =>
      store.acknowledgeLedger('budget-a', {
        transactions: [],
        removals: [],
        openings: [{ financialAccountId: id, actualTransactionId: 'row-y' }],
      }),
    ).toThrow('financial-account-not-mapped');
  });

  it('forgets the opening row when the account is unmapped, so a new mapping finds it again', () => {
    const id = mapped();
    store.acknowledgeLedger('budget-a', {
      transactions: [],
      removals: [],
      openings: [{ financialAccountId: id, actualTransactionId: 'row-open' }],
    });
    // Changing only the start date keeps it.
    store.mapAccount(id, 'budget-a', 'actual-wallet', '2026-11-01');
    expect(openingRow()).toBe('row-open');
    store.unmapAccount(id, 'budget-a');
    store.mapAccount(id, 'budget-a', 'actual-other', null);
    expect(openingRow()).toBeNull();
  });
});

describe('when each account was last collected', () => {
  // Each account's collection through each connection, keyed by connection.
  function collection() {
    return Object.fromEntries(
      store
        .accountList()
        .map(account => [
          account.name,
          Object.fromEntries(
            account.collections.map(({ connectionId, seenAt, missing }) => [
              connectionId,
              { seenAt, missing },
            ]),
          ),
        ]),
    );
  }
  const here = source.connectionId;
  const savings = {
    externalId: 'savings-account',
    definition: { name: 'Fixture savings', type: 'bank' as const, currency },
  };
  const wallet = batch().accounts[0];
  function twoThenOne(second: Partial<SourceBatch>) {
    store.ingestBatch(
      batch({
        version: 1,
        observedAt: '2026-11-12T12:00:00Z',
        accounts: [wallet, savings],
        transactions: [],
      }),
    );
    store.ingestBatch(
      batch({
        version: 2,
        observedAt: '2026-11-13T08:00:00Z',
        accounts: [wallet],
        transactions: [],
        ...second,
      }),
    );
  }

  it('dates each account by when the source last fetched it', () => {
    store.ingestBatch(
      batch({ version: 1, observedAt: '2026-11-12T12:00:00Z' }),
    );
    expect(collection()).toEqual({
      'Fixture wallet': {
        [here]: { seenAt: '2026-11-12T12:00:00Z', missing: false },
      },
    });
    // A later batch that re-sends an account fetched earlier keeps that time.
    store.ingestBatch(
      batch({
        version: 2,
        observedAt: '2026-11-14T08:00:00Z',
        accounts: [{ ...wallet, observedAt: '2026-11-13T07:00:00Z' }],
      }),
    );
    expect(collection()['Fixture wallet'][here].seenAt).toBe(
      '2026-11-13T07:00:00Z',
    );
  });

  it('marks an account the latest batch from its connection left out', () => {
    twoThenOne({});
    expect(collection()).toEqual({
      'Fixture wallet': {
        [here]: { seenAt: '2026-11-13T08:00:00Z', missing: false },
      },
      'Fixture savings': {
        [here]: { seenAt: '2026-11-12T12:00:00Z', missing: true },
      },
    });
  });

  it('marks every account when the latest batch from its connection has none', () => {
    twoThenOne({ accounts: [] });
    expect(collection()['Fixture wallet'][here].missing).toBe(true);
    expect(collection()['Fixture savings'][here].missing).toBe(true);
  });

  it('does not call an account the source sent but could not read missing, and keeps its date', () => {
    twoThenOne({
      rejected: [
        {
          kind: 'account',
          externalId: 'savings-account',
          reason: 'malformed-record',
        },
      ],
    });
    expect(collection()['Fixture savings'][here]).toEqual({
      seenAt: '2026-11-12T12:00:00Z',
      missing: false,
    });
  });

  it('does not call an account whose registration is refused missing, and keeps its date', () => {
    twoThenOne({
      accounts: [
        wallet,
        {
          ...savings,
          definition: { ...savings.definition, type: 'credit_card' as const },
        },
      ],
    });
    expect(collection()['Fixture savings'][here]).toEqual({
      seenAt: '2026-11-12T12:00:00Z',
      missing: false,
    });
  });

  it('does not call an account missing because a batch that lists only some accounts left it out', () => {
    twoThenOne({ accountsComplete: false });
    expect(collection()['Fixture savings'][here]).toEqual({
      seenAt: '2026-11-12T12:00:00Z',
      missing: false,
    });
    // The accounts it did list are still dated.
    expect(collection()['Fixture wallet'][here]).toEqual({
      seenAt: '2026-11-13T08:00:00Z',
      missing: false,
    });
    // A later complete batch still finds the account gone.
    store.ingestBatch(
      batch({
        version: 3,
        observedAt: '2026-11-14T08:00:00Z',
        accounts: [wallet],
        transactions: [],
      }),
    );
    expect(collection()['Fixture savings'][here].missing).toBe(true);
  });

  it('keeps the newer date when an older batch arrives late', () => {
    store.ingestBatch(
      batch({ version: 2, observedAt: '2026-11-13T08:00:00Z' }),
    );
    store.ingestBatch(
      batch({ version: 1, observedAt: '2026-11-12T12:00:00Z' }),
    );
    expect(collection()['Fixture wallet'][here]).toEqual({
      seenAt: '2026-11-13T08:00:00Z',
      missing: false,
    });
  });

  it("judges each of an account's connections on its own", () => {
    const other = { provider: 'fixture-wallet', connectionId: 'wallet-2' };
    store.ingestBatch(
      batch({
        version: 1,
        observedAt: '2026-11-12T12:00:00Z',
        accounts: [wallet, savings],
        transactions: [],
      }),
    );
    // The same account also comes through a second connection.
    const id = store.resolveAccount(source, 'savings-account').id;
    db.prepare(
      'INSERT INTO financial_account_sources(profile_id,provider,connection_id,external_id,account_id) VALUES (?,?,?,?,?)',
    ).run(
      'profile-a',
      other.provider,
      other.connectionId,
      'savings-elsewhere',
      id,
    );
    store.ingestBatch(
      batch({
        source: other,
        version: 1,
        observedAt: '2026-11-13T09:00:00Z',
        accounts: [{ ...savings, externalId: 'savings-elsewhere' }],
        transactions: [],
      }),
    );
    store.ingestBatch(
      batch({
        version: 2,
        observedAt: '2026-11-14T08:00:00Z',
        accounts: [wallet],
        transactions: [],
      }),
    );
    expect(collection()['Fixture savings']).toEqual({
      [here]: { seenAt: '2026-11-12T12:00:00Z', missing: true },
      'wallet-2': { seenAt: '2026-11-13T09:00:00Z', missing: false },
    });
  });

  it('gives no date to an account no batch has carried since collection dates began', () => {
    store.ingestBatch(
      batch({ version: 1, observedAt: '2026-11-12T12:00:00Z' }),
    );
    db.prepare(
      'UPDATE financial_account_sources SET seen_version=NULL, seen_at=NULL',
    ).run();
    expect(collection()['Fixture wallet'][here]).toEqual({
      seenAt: null,
      missing: false,
    });
  });
});
