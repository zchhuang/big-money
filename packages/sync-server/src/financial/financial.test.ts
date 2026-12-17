import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createVault } from '#plaid/vault';
import { addPerson, createOwnerTables } from '#profiles/testing';

import type { AccountDefinition, Observation, Source } from './models';
import { actualAmount, decimalToMoney } from './money';
import { dropRefundTables } from './refunds/schema';
import {
  applyFinancialSchema,
  dropAccountSeen,
  dropBalanceHistory,
  dropFinancialSchema,
  dropLeftOut,
} from './schema';
import { createFinancialStore } from './store';
import { dropTransferTables } from './transfers/schema';

const currency = { code: 'USD', scale: 2 };
const source: Source = { provider: 'plaid', connectionId: 'sandbox-item-1' };
const time = '2026-11-12T12:00:00Z';
let db: Database.Database;
const vault = createVault(randomBytes(32));
let store: ReturnType<typeof createFinancialStore>;
let accountId: string;
function definition(
  type: AccountDefinition['type'] = 'bank',
): AccountDefinition {
  return { name: type, currency, type };
}
function observation(patch: Partial<Observation> = {}): Observation {
  return {
    externalId: 'purchase-1',
    sourceAccountId: 'account-1',
    accountId,
    version: 1,
    observedAt: time,
    date: '2026-11-11',
    amount: { ...currency, minor: '-1299' },
    description: 'Fixture merchant',
    status: 'posted',
    verification: 'verified',
    raw: { source: 'fixture', amount: '12.99' },
    ...patch,
  };
}
beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a', ['budget-a', 'budget-b']);
  addPerson(db, 'user-b', 'profile-b', ['budget-c']);
  applyFinancialSchema(db);
  store = createFinancialStore(db, vault, 'profile-a');
  accountId = store.registerAccount(source, 'account-1', definition()).id;
});
afterEach(() => db.close());

describe('exact money', () => {
  it("parses minor units exactly and converts to Actual's hundredths only without loss", () => {
    expect(decimalToMoney('-0.29', currency).minor).toBe('-29');
    expect(decimalToMoney('0012.9900', currency).minor).toBe('1299');
    expect(
      actualAmount(decimalToMoney('1200', { code: 'JPY', scale: 0 })),
    ).toBe(120000);
    expect(
      actualAmount(decimalToMoney('1.230', { code: 'KWD', scale: 3 })),
    ).toBe(123);
    expect(() => decimalToMoney('1.001', currency)).toThrow('precision-loss');
    expect(() =>
      actualAmount(decimalToMoney('1.231', { code: 'KWD', scale: 3 })),
    ).toThrow('precision-loss');
    expect(() =>
      actualAmount({ ...currency, minor: '9007199254740992' }),
    ).toThrow('overflow');
    expect(() => decimalToMoney('1e3', currency)).toThrow('decimal');
  });
});

describe('account mapping and import start date', () => {
  it('keeps transactions before the start date out of the ledger plan', () => {
    store.ingest(source, [
      observation({ externalId: 'old', date: '2026-10-31' }),
      observation({ externalId: 'first-day', date: '2026-11-01' }),
    ]);
    expect(
      store.mapAccount(accountId, 'budget-a', 'actual-bank', '2026-11-01'),
    ).toEqual(
      expect.objectContaining({
        actualAccountId: 'actual-bank',
        importStartDate: '2026-11-01',
      }),
    );
    const plan = store.projection('budget-a', 'USD');
    const old = store.transactions().find(tx => tx.externalId === 'old');
    expect(plan.upserts.map(row => row.transaction.date)).toEqual([
      '2026-11-01',
    ]);
    expect(plan.excluded).toEqual([
      { canonicalId: old?.id, reason: 'before-import-start' },
    ]);
  });

  it('keeps updating a written transaction when a later start date would exclude it', () => {
    store.ingest(source, [observation({ date: '2026-11-05' })]);
    store.mapAccount(accountId, 'budget-a', 'actual-bank', null);
    const [tx] = store.transactions();
    store.acknowledgeLedger('budget-a', {
      transactions: [{ canonicalId: tx.id, actualTransactionId: 'row-1' }],
      removals: [],
    });

    store.mapAccount(accountId, 'budget-a', 'actual-bank', '2026-11-10');
    store.ingest(source, [
      observation({
        date: '2026-11-05',
        version: 2,
        amount: { ...currency, minor: '-1550' },
      }),
    ]);

    const plan = store.projection('budget-a', 'USD');
    expect(plan.excluded).toEqual([]);
    expect(plan.upserts).toEqual([
      expect.objectContaining({
        canonicalId: tx.id,
        actualTransactionId: 'row-1',
        transaction: expect.objectContaining({ amount: -1550 }),
      }),
    ]);
  });

  it('changes the start date for the same Actual account and refuses a different one', () => {
    store.mapAccount(accountId, 'budget-a', 'actual-bank', '2026-11-01');
    store.mapAccount(accountId, 'budget-a', 'actual-bank', null);
    expect(store.account(accountId, 'budget-a')).toMatchObject({
      actualAccountId: 'actual-bank',
      importStartDate: null,
    });
    expect(() =>
      store.mapAccount(accountId, 'budget-a', 'other-bank', '2026-11-01'),
    ).toThrow('financial-account-already-mapped');
    expect(() =>
      store.mapAccount(accountId, 'budget-a', 'actual-bank', '2026-02-30'),
    ).toThrow('invalid-financial-date');
    expect(store.account(accountId, 'budget-a').actualAccountId).toBe(
      'actual-bank',
    );
  });

  it("lists only the profile's accounts", () => {
    const other = createFinancialStore(db, vault, 'profile-b');
    other.registerAccount(source, 'account-1', definition('credit_card'));
    expect(store.accounts().map(acct => acct.id)).toEqual([accountId]);
    expect(other.accounts().map(acct => acct.type)).toEqual(['credit_card']);
  });
});

describe('accounts and ownership', () => {
  it('keeps identities stable across retries and explicitly maps a second source to the same account', () => {
    expect(store.registerAccount(source, 'account-1', definition()).id).toBe(
      accountId,
    );
    const csv = { provider: 'csv', connectionId: 'bank-statement' };
    expect(
      store.registerAccount(csv, 'export-account', definition(), accountId).id,
    ).toBe(accountId);
    store.mapAccount(accountId, 'budget-a', 'actual-bank', null);
    expect(store.account(accountId, 'budget-a').actualAccountId).toBe(
      'actual-bank',
    );
    expect(() =>
      store.mapAccount(accountId, 'budget-a', 'different-bank', null),
    ).toThrow('already-mapped');
    expect(() =>
      store.registerAccount(
        csv,
        'export-account',
        definition('wallet'),
        accountId,
      ),
    ).toThrow('definition-conflict');
  });
  it('isolates identical source IDs by profile and connection and checks source-account ownership', () => {
    const other = createFinancialStore(db, vault, 'profile-b');
    expect(() => other.account(accountId)).toThrow('not-found');
    expect(() =>
      store.ingest(source, [observation({ sourceAccountId: 'wrong-account' })]),
    ).toThrow('source-account-not-mapped');
    const otherId = other.registerAccount(source, 'account-1', definition()).id;
    expect(otherId).not.toBe(accountId);
    const secondSource = { ...source, connectionId: 'another-item' };
    expect(() => store.ingest(secondSource, [observation()])).toThrow(
      'source-account-not-mapped',
    );
    expect(() =>
      store.ingest(source, [observation({ accountId: otherId })]),
    ).toThrow('not-found');
    db.prepare('UPDATE files SET deleted=1 WHERE id=?').run('budget-a');
    expect(() => store.projection('budget-a', 'USD')).toThrow(
      'budget-not-active',
    );
    expect(() => store.mapAccount(accountId, 'budget-a', 'bank', null)).toThrow(
      'budget-not-active',
    );
  });
  it("refuses another profile's budget and writes no link to it", () => {
    store.ingest(source, [observation()]);
    const [tx] = store.transactions();
    expect(() =>
      store.mapAccount(accountId, 'budget-c', 'actual-bank', null),
    ).toThrow('budget-not-active');
    expect(() => store.projection('budget-c', 'USD')).toThrow(
      'budget-not-active',
    );
    expect(() => store.accounts('budget-c')).toThrow('budget-not-active');
    expect(() =>
      store.acknowledgeLedger('budget-c', {
        transactions: [{ canonicalId: tx.id, actualTransactionId: 'row-c' }],
        removals: [],
      }),
    ).toThrow('budget-not-active');
    expect(
      db
        .prepare(
          'SELECT file_id FROM financial_account_links UNION ALL SELECT file_id FROM financial_transaction_links',
        )
        .all(),
    ).toEqual([]);
  });
  it('preserves investment accounts but rejects flattening securities activity into cash transactions', () => {
    const investment = store.registerAccount(
      source,
      'brokerage',
      definition('investment'),
    );
    expect(investment.type).toBe('investment');
    expect(() =>
      store.ingest(source, [
        observation({ accountId: investment.id, sourceAccountId: 'brokerage' }),
      ]),
    ).toThrow('investment-requires-product-model');
  });
});

describe('atomic source ingestion', () => {
  it('replays idempotently, tolerates later receipt times, and preserves encrypted raw revisions', () => {
    const first = store.ingest(source, [observation()])[0];
    expect(
      store.ingest(source, [
        observation({ observedAt: '2026-11-12T13:00:00Z' }),
      ])[0],
    ).toMatchObject({ id: first.id, outcome: 'unchanged' });
    store.ingest(source, [
      observation({ version: 2, amount: { ...currency, minor: '-1499' } }),
    ]);
    expect(store.transactions()).toMatchObject([
      { id: first.id, amount: { minor: '-1499' } },
    ]);
    expect(store.history(source, 'purchase-1')).toHaveLength(2);
    expect(store.history(source, 'purchase-1')[0].raw).toEqual(
      observation().raw,
    );
    expect(
      JSON.stringify(
        db.prepare('SELECT payload FROM financial_observations').all(),
      ),
    ).not.toContain('Fixture merchant');
    const reopened = new Database(db.serialize());
    try {
      expect(
        createFinancialStore(reopened, vault, 'profile-a').transactions()[0].id,
      ).toBe(first.id);
    } finally {
      reopened.close();
    }
  });
  it('rejects conflicting source versions and rolls the entire batch back', () => {
    store.ingest(source, [observation()]);
    expect(() =>
      store.ingest(source, [
        observation({ externalId: 'new' }),
        observation({ description: 'changed with same version' }),
      ]),
    ).toThrow('source-version-conflict');
    expect(store.transactions()).toHaveLength(1);
    expect(store.history(source, 'new')).toHaveLength(0);
  });
  it('retains stale observations without regressing current financial state', () => {
    store.ingest(source, [observation({ version: 5 })]);
    expect(
      store.ingest(source, [
        observation({ version: 4, amount: { ...currency, minor: '-1' } }),
      ])[0].outcome,
    ).toBe('stale');
    expect(store.transactions()[0].amount.minor).toBe('-1299');
    expect(store.history(source, 'purchase-1').map(o => o.version)).toEqual([
      4, 5,
    ]);
  });
  it('links pending to posted and ignores removal of the old pending source ID', () => {
    const pending = store.ingest(source, [
      observation({ externalId: 'pending', status: 'pending' }),
    ])[0];
    store.mapAccount(accountId, 'budget-a', 'actual-bank', null);
    expect(store.projection('budget-a', 'USD').upserts).toMatchObject([
      { canonicalId: pending.id, transaction: { pending: true } },
    ]);
    const posted = store.ingest(source, [
      observation({
        externalId: 'posted',
        replacesExternalId: 'pending',
        version: 2,
      }),
    ])[0];
    expect(posted.id).toBe(pending.id);
    store.acknowledgeLedger('budget-a', {
      transactions: [
        { canonicalId: posted.id, actualTransactionId: 'actual-transaction' },
      ],
      removals: [],
    });
    expect(
      store.ingest(source, [
        observation({ externalId: 'pending', version: 3, status: 'removed' }),
      ])[0].outcome,
    ).toBe('superseded');
    expect(store.projection('budget-a', 'USD').deletions).toEqual([]);
    expect(store.projection('budget-a', 'USD').upserts[0]).toMatchObject({
      canonicalId: pending.id,
      actualTransactionId: 'actual-transaction',
      transaction: { pending: false },
    });
    store.ingest(source, [
      observation({ externalId: 'posted', version: 4, status: 'removed' }),
    ]);
    expect(store.projection('budget-a', 'USD').deletions).toEqual([
      {
        canonicalId: pending.id,
        account: 'actual-bank',
        actualTransactionId: 'actual-transaction',
        importedId: `big-money:${pending.id}`,
        removalAcknowledged: false,
      },
    ]);
  });
  it('accepts a posted replacement after pending removal in the same sync batch', () => {
    const pending = store.ingest(source, [
      observation({ externalId: 'pending', status: 'pending' }),
    ])[0];
    store.ingest(source, [
      observation({ externalId: 'pending', version: 2, status: 'removed' }),
    ]);
    const posted = store.ingest(source, [
      observation({
        externalId: 'posted',
        replacesExternalId: 'pending',
        version: 2,
      }),
    ])[0];
    expect(posted.id).toBe(pending.id);
    expect(store.transactions()[0].status).toBe('posted');
  });
  it('handles posted-before-pending ordering without creating a second transaction', () => {
    const posted = store.ingest(source, [
      observation({
        externalId: 'posted',
        replacesExternalId: 'pending',
        version: 2,
      }),
    ])[0];
    expect(
      store.ingest(source, [
        observation({ externalId: 'pending', status: 'pending', version: 1 }),
      ])[0],
    ).toMatchObject({ id: posted.id, outcome: 'stale' });
    expect(store.transactions()).toHaveLength(1);
  });
  it('supports an explicit pending-to-posted transition in the same source batch', () => {
    const results = store.ingest(source, [
      observation({ externalId: 'pending', status: 'pending' }),
      observation({ externalId: 'posted', replacesExternalId: 'pending' }),
    ]);
    expect(results[0].id).toBe(results[1].id);
    expect(store.transactions()[0].status).toBe('posted');
  });
  it('keeps two genuine same-amount purchases separate and rejects ambiguous pending links', () => {
    const [first, second] = store.ingest(source, [
      observation({ externalId: 'one' }),
      observation({ externalId: 'two' }),
    ]);
    expect(first.id).not.toBe(second.id);
    expect(() =>
      store.ingest(source, [
        observation({
          externalId: 'two',
          replacesExternalId: 'one',
          version: 2,
        }),
      ]),
    ).toThrow('pending-link-conflict');
  });
  it('rejects wrong currency, invalid dates, unsafe revisions and invalid raw data', () => {
    expect(() =>
      store.ingest(source, [
        observation({ amount: { code: 'EUR', scale: 2, minor: '-12' } }),
      ]),
    ).toThrow('currency-mismatch');
    expect(() =>
      store.ingest(source, [observation({ date: '2026-02-30' })]),
    ).toThrow('invalid-financial-date');
    expect(() => store.ingest(source, [observation({ version: 0.5 })])).toThrow(
      'version',
    );
    expect(() =>
      store.ingest(source, [observation({ raw: { amount: NaN } })]),
    ).toThrow('json');
    expect(store.transactions()).toEqual([]);
  });
  it("cascades deleting the person through their profile's records and links", () => {
    store.ingest(source, [observation()]);
    store.mapAccount(accountId, 'budget-a', 'actual-bank', null);
    const [tx] = store.transactions();
    store.acknowledgeLedger('budget-a', {
      transactions: [{ canonicalId: tx.id, actualTransactionId: 'row-1' }],
      removals: [],
    });
    store.ingestBatch({
      source,
      version: 2,
      observedAt: '2026-11-12T12:00:00Z',
      accounts: [
        {
          externalId: 'account-1',
          definition: definition(),
          balance: {
            current: { code: 'USD', scale: 2, minor: '100' },
            asOf: '2026-11-12T12:00:00Z',
          },
        },
      ],
      transactions: [],
      coverage: { kind: 'partial', removed: [] },
      rejected: [],
    });
    expect(store.balances()).toHaveLength(1);
    const other = createFinancialStore(db, vault, 'profile-b');
    other.registerAccount(source, 'account-1', definition());
    db.prepare('DELETE FROM users WHERE id=?').run('user-a');
    for (const table of [
      'financial_account_balances',
      'financial_balance_history',
      'financial_transfer_matches',
      'financial_refund_matches',
      'financial_observations',
      'financial_transaction_links',
      'financial_account_links',
      'financial_source_versions',
      'financial_accounts_left_out',
    ]) {
      expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
    }
    expect(
      db.prepare('SELECT profile_id FROM financial_accounts').all(),
    ).toEqual([{ profile_id: 'profile-b' }]);
    dropRefundTables(db);
    dropTransferTables(db);
    dropAccountSeen(db);
    dropBalanceHistory(db);
    dropLeftOut(db);
    db.exec(
      'DROP TABLE financial_account_balances; DROP TABLE financial_transaction_links; DROP TABLE financial_account_links;',
    );
    dropFinancialSchema(db);
    expect(
      db
        .prepare("SELECT name FROM sqlite_master WHERE name LIKE 'financial_%'")
        .all(),
    ).toEqual([]);
  });
});

describe('ledger projection', () => {
  it('projects bank/card/wallet fixtures without changing categories or silently matching transfers', () => {
    const sources = [
      source,
      { provider: 'plaid', connectionId: 'card' },
      { provider: 'gmail', connectionId: 'venmo' },
      { provider: 'paypal', connectionId: 'wallet' },
    ];
    const types = [
      'bank',
      'credit_card',
      'wallet',
      'wallet',
    ] satisfies AccountDefinition['type'][];
    for (let i = 0; i < sources.length; i++) {
      const account =
        i === 0
          ? store.account(accountId)
          : store.registerAccount(
              sources[i],
              'source-account',
              definition(types[i]),
            );
      store.mapAccount(account.id, 'budget-a', `actual-${i}`, null);
      const input = observation({
        accountId: account.id,
        sourceAccountId: i === 0 ? 'account-1' : 'source-account',
        externalId: `fixture-${i}`,
      });
      store.ingest(sources[i], [input]);
      store.ingest(sources[i], [input]);
    }
    const plan = store.projection('budget-a', 'USD');
    expect(plan.upserts).toHaveLength(4);
    expect(new Set(plan.upserts.map(p => p.transaction.imported_id)).size).toBe(
      4,
    );
    for (const change of plan.upserts) {
      expect(change.transaction.amount).toBe(-1299);
      expect(change.transaction).not.toHaveProperty('category');
      expect(change.transaction).not.toHaveProperty('notes');
      expect(change.transaction).not.toHaveProperty('transfer_id');
    }
  });
  it('excludes pending, unverified, unmapped and incompatible-currency data explicitly', () => {
    store.ingest(source, [observation()]);
    expect(store.projection('budget-a', 'USD').excluded[0].reason).toBe(
      'unmapped-account',
    );
    store.mapAccount(accountId, 'budget-a', 'actual-bank', null);
    expect(store.projection('budget-a', 'EUR').excluded[0].reason).toBe(
      'currency-mismatch',
    );
    const current = store.transactions()[0];
    store.acknowledgeLedger('budget-a', {
      transactions: [
        { canonicalId: current.id, actualTransactionId: 'actual-tx' },
      ],
      removals: [],
    });
    store.ingest(source, [
      observation({
        version: 2,
        status: 'removed',
        verification: 'unverified',
      }),
    ]);
    const plan = store.projection('budget-a', 'USD');
    expect(plan.deletions).toEqual([]);
    expect(plan.excluded[0].reason).toBe('unverified');
  });
});

describe('removal acknowledgement', () => {
  it('lists a transaction for removal again after it comes back and is removed a second time', () => {
    store.mapAccount(accountId, 'budget-a', 'actual-bank', null);
    store.ingest(source, [observation({ status: 'pending' })]);
    const [tx] = store.transactions();
    store.ingest(source, [observation({ status: 'removed', version: 2 })]);
    expect(store.projection('budget-a', 'USD').deletions).toEqual([
      expect.objectContaining({ canonicalId: tx.id }),
    ]);
    // The app had written no row, so it acknowledges the removal alone.
    store.acknowledgeLedger('budget-a', {
      transactions: [],
      removals: [tx.id],
    });
    // It stays listed, so a budget that receives the row late still deletes it.
    expect(store.projection('budget-a', 'USD').deletions).toEqual([
      expect.objectContaining({
        canonicalId: tx.id,
        removalAcknowledged: true,
      }),
    ]);

    // The bank brings it back as posted; the app writes a row for it.
    store.ingest(source, [observation({ status: 'posted', version: 3 })]);
    store.acknowledgeLedger('budget-a', {
      transactions: [{ canonicalId: tx.id, actualTransactionId: 'row-1' }],
      removals: [],
    });

    store.ingest(source, [observation({ status: 'removed', version: 4 })]);
    expect(store.projection('budget-a', 'USD').deletions).toEqual([
      {
        canonicalId: tx.id,
        account: 'actual-bank',
        actualTransactionId: 'row-1',
        importedId: `big-money:${tx.id}`,
        removalAcknowledged: false,
      },
    ]);
  });
});

describe('one profile, several budgets', () => {
  it("is not blocked by another profile's leftover link, and still refuses its budget rows", () => {
    const other = createFinancialStore(db, vault, 'profile-b');
    const otherAccount = other.registerAccount(
      { provider: 'plaid', connectionId: 'sandbox-item-2' },
      'account-1',
      definition(),
    ).id;
    other.ingest({ provider: 'plaid', connectionId: 'sandbox-item-2' }, [
      observation({ accountId: otherAccount }),
    ]);
    const [otherTx] = other.transactions();
    // Links a profile keeps in a budget it no longer holds.
    db.prepare(
      "INSERT INTO financial_account_links(file_id,profile_id,account_id,actual_account_id) VALUES ('budget-a','profile-b',?,'actual-checking')",
    ).run(otherAccount);
    db.prepare(
      "INSERT INTO financial_transaction_links(file_id,profile_id,transaction_id,actual_transaction_id) VALUES ('budget-a','profile-b',?,'row-1')",
    ).run(otherTx.id);
    store.ingest(source, [observation()]);
    const [tx] = store.transactions();

    // A leftover link does not block the account: links feed it only
    // through a profile that holds the budget.
    expect(
      store.mapAccount(accountId, 'budget-a', 'actual-checking', null),
    ).toMatchObject({ actualAccountId: 'actual-checking' });
    expect(() =>
      store.acknowledgeLedger('budget-a', {
        transactions: [{ canonicalId: tx.id, actualTransactionId: 'row-1' }],
        removals: [],
      }),
    ).toThrow('financial-transaction-already-mapped');
  });

  it('holds an account mapped in one budget as unmapped in another until it is mapped there', () => {
    const savings = store.registerAccount(source, 'account-2', definition()).id;
    store.ingest(source, [
      observation({ externalId: 'checking-buy' }),
      observation({
        externalId: 'savings-buy',
        accountId: savings,
        sourceAccountId: 'account-2',
      }),
    ]);
    store.mapAccount(accountId, 'budget-a', 'actual-checking', null);

    const planA = store.projection('budget-a', 'USD');
    const planB = store.projection('budget-b', 'USD');
    const ids = (plan: typeof planA) =>
      [...plan.upserts, ...plan.excluded].map(entry => entry.canonicalId);
    const [checking, saving] = ['checking-buy', 'savings-buy'].map(
      externalId =>
        store.transactions().find(tx => tx.externalId === externalId)?.id,
    );

    expect(planA.upserts.map(row => row.canonicalId)).toEqual([checking]);
    expect(planB.upserts).toEqual([]);
    expect(ids(planB).sort()).toEqual([checking, saving].sort());
    // An account waits in every budget it is not mapped in.
    expect(planA.excluded).toEqual([
      { canonicalId: saving, reason: 'unmapped-account' },
    ]);
    expect(
      store.accounts('budget-b').map(acct => acct.actualAccountId),
    ).toEqual([null, null]);
  });

  it("refuses to acknowledge another budget's transaction and writes nothing", () => {
    store.ingest(source, [observation()]);
    store.mapAccount(accountId, 'budget-a', 'actual-checking', null);
    const [tx] = store.transactions();

    expect(() =>
      store.acknowledgeLedger('budget-b', {
        transactions: [{ canonicalId: tx.id, actualTransactionId: 'row-b' }],
        removals: [],
      }),
    ).toThrow('financial-transaction-not-in-budget');
    store.ingest(source, [observation({ status: 'removed', version: 2 })]);
    expect(() =>
      store.acknowledgeLedger('budget-b', {
        transactions: [],
        removals: [tx.id],
      }),
    ).toThrow('financial-transaction-not-in-budget');
    expect(store.projection('budget-a', 'USD').deletions).toEqual([
      expect.objectContaining({
        canonicalId: tx.id,
        actualTransactionId: null,
        removalAcknowledged: false,
      }),
    ]);
  });

  it('maps one account into several budgets, each with its own budget rows', () => {
    store.ingest(source, [observation()]);
    store.mapAccount(accountId, 'budget-a', 'actual-checking', null);
    const [tx] = store.transactions();
    store.acknowledgeLedger('budget-a', {
      transactions: [{ canonicalId: tx.id, actualTransactionId: 'row-a' }],
      removals: [],
    });

    expect(
      store.mapAccount(accountId, 'budget-b', 'actual-joint', '2026-11-01'),
    ).toMatchObject({
      actualFileId: 'budget-b',
      actualAccountId: 'actual-joint',
      importStartDate: '2026-11-01',
    });
    expect(store.account(accountId, 'budget-a')).toMatchObject({
      actualFileId: 'budget-a',
      actualAccountId: 'actual-checking',
      importStartDate: null,
    });
    // Budget B has not written the row yet; budget A's row is not B's.
    expect(store.projection('budget-b', 'USD').upserts).toEqual([
      expect.objectContaining({
        canonicalId: tx.id,
        actualTransactionId: null,
      }),
    ]);
    store.acknowledgeLedger('budget-b', {
      transactions: [{ canonicalId: tx.id, actualTransactionId: 'row-b' }],
      removals: [],
    });
    expect(
      ['budget-a', 'budget-b'].map(
        fileId =>
          store.projection(fileId, 'USD').upserts[0].actualTransactionId,
      ),
    ).toEqual(['row-a', 'row-b']);

    // A removal is acknowledged per budget, and a return clears both.
    store.ingest(source, [observation({ status: 'removed', version: 2 })]);
    store.acknowledgeLedger('budget-a', {
      transactions: [],
      removals: [tx.id],
    });
    expect(
      ['budget-a', 'budget-b'].map(
        fileId =>
          store.projection(fileId, 'USD').deletions[0].removalAcknowledged,
      ),
    ).toEqual([true, false]);
    store.ingest(source, [observation({ status: 'posted', version: 3 })]);
    expect(
      db
        .prepare(
          'SELECT count(*) AS n FROM financial_transaction_links WHERE removal_acknowledged=1',
        )
        .get(),
    ).toEqual({ n: 0 });
  });

  it('lets two budgets use the same Actual account ID for different accounts', () => {
    const savings = store.registerAccount(source, 'account-2', definition()).id;
    store.mapAccount(accountId, 'budget-a', 'shared-id', null);
    expect(
      store.mapAccount(savings, 'budget-b', 'shared-id', null),
    ).toMatchObject({ actualFileId: 'budget-b' });
  });
});

describe('several accounts feeding one Actual account', () => {
  it('maps a second account to an Actual account already in use, and keeps each account to one link per budget', () => {
    const savings = store.registerAccount(source, 'account-2', definition()).id;
    store.mapAccount(accountId, 'budget-a', 'actual-checking', null);
    expect(
      store.mapAccount(savings, 'budget-a', 'actual-checking', '2026-11-01'),
    ).toMatchObject({
      actualAccountId: 'actual-checking',
      importStartDate: '2026-11-01',
    });
    expect(store.account(accountId, 'budget-a').actualAccountId).toBe(
      'actual-checking',
    );
    expect(() =>
      store.mapAccount(savings, 'budget-a', 'actual-other', null),
    ).toThrow('financial-account-already-mapped');
  });

  it('plans rows from both accounts into the one Actual account, each with its own import ID', () => {
    const savings = store.registerAccount(source, 'account-2', definition()).id;
    store.mapAccount(accountId, 'budget-a', 'actual-checking', null);
    store.mapAccount(savings, 'budget-a', 'actual-checking', null);
    // A move between the two accounts, and two same-day charges of the same
    // amount: four rows, none merged.
    store.ingest(source, [
      observation({
        externalId: 'move-out',
        amount: { ...currency, minor: '-5000' },
      }),
      observation({
        externalId: 'move-in',
        sourceAccountId: 'account-2',
        accountId: savings,
        amount: { ...currency, minor: '5000' },
      }),
      observation({ externalId: 'coffee-1' }),
      observation({
        externalId: 'coffee-2',
        sourceAccountId: 'account-2',
        accountId: savings,
      }),
    ]);
    const plan = store.projection('budget-a', 'USD');
    expect(plan.excluded).toEqual([]);
    expect(plan.upserts.map(u => u.transaction.account)).toEqual(
      Array(4).fill('actual-checking'),
    );
    expect(new Set(plan.upserts.map(u => u.transaction.imported_id)).size).toBe(
      4,
    );
    expect(plan.upserts.reduce((sum, u) => sum + u.transaction.amount, 0)).toBe(
      -2598,
    );
  });

  it('keeps the start date of each account apart', () => {
    const savings = store.registerAccount(source, 'account-2', definition()).id;
    store.mapAccount(accountId, 'budget-a', 'actual-checking', null);
    store.mapAccount(savings, 'budget-a', 'actual-checking', '2026-11-12');
    store.ingest(source, [
      observation({ externalId: 'old-1' }),
      observation({
        externalId: 'old-2',
        sourceAccountId: 'account-2',
        accountId: savings,
      }),
    ]);
    const plan = store.projection('budget-a', 'USD');
    expect(plan.upserts).toHaveLength(1);
    expect(plan.excluded).toEqual([
      expect.objectContaining({ reason: 'before-import-start' }),
    ]);
  });
});
