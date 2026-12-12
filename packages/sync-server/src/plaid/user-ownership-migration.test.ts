import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { addValuationRows } from '#financial/portfolio/schema';
import { addRefundTables } from '#financial/refunds/schema';
import {
  addAccountBalances,
  addImportStartDate,
  addOpeningRows,
  addRemovalAcknowledged,
  createFinancialSchema,
} from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { addTransferTables } from '#financial/transfers/schema';
import { moveBankDataToProfiles } from '#profiles/ownership-migration';
import { createProfileService } from '#profiles/service';

import { createPlaidSchema } from './schema';
import { createPlaidStore } from './store';
import {
  moveBankDataToBudgets,
  moveBankDataToUsers,
  readEncryptionKey,
} from './user-ownership-migration';
import { createVault } from './vault';

const key = randomBytes(32);
const vault = createVault(key);
const oldContext = (fileId: string, ...parts: (string | number)[]) =>
  JSON.stringify(['financial-v1', fileId, ...parts]);
let db: Database.Database;

// A server as it was before user accounts: Ada owns two budgets, each with
// its own Plaid Item and financial records; Bob owns one budget.
function seedBudget(
  fileId: string,
  itemId: string,
  mapped: boolean,
  accountId: string,
) {
  const now = '2026-12-01T00:00:00.000Z';
  db.prepare(
    'INSERT INTO plaid_items(id, file_id, environment, token, metadata, revision, cursor, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 3, ?, ?, ?)',
  ).run(
    itemId,
    fileId,
    'sandbox',
    vault.seal(`token-${itemId}`, `${fileId}:${itemId}:token`),
    vault.seal({ item_id: itemId }, `${fileId}:${itemId}:metadata`),
    `cursor-${itemId}`,
    now,
    now,
  );
  db.prepare(
    'INSERT INTO plaid_records(item_id, kind, id, account_id, payload, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    itemId,
    'account',
    'plaid-account',
    'plaid-account',
    vault.seal(
      { name: `record-${itemId}` },
      `${fileId}:${itemId}:account:plaid-account`,
    ),
    now,
  );
  db.prepare(
    'INSERT INTO plaid_webhook_events(id, item_id, type, code, payload, received_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    `event-${itemId}`,
    itemId,
    'ITEM',
    'ERROR',
    vault.seal({ code: 'ERROR' }, `${fileId}:${itemId}:event:event-${itemId}`),
    now,
  );
  db.prepare(
    'INSERT INTO plaid_link_sessions(id, file_id, user_id, link_token, expires_at) VALUES (?, ?, ?, ?, ?)',
  ).run(`link-${itemId}`, fileId, 'someone', 'sealed', '2999-01-01');

  const source = { provider: 'plaid', connectionId: itemId };
  db.prepare(
    'INSERT INTO financial_accounts(file_id, id, actual_account_id, import_start_date, payload) VALUES (?, ?, ?, ?, ?)',
  ).run(
    fileId,
    accountId,
    mapped ? `actual-${accountId}` : null,
    mapped ? '2026-11-01' : null,
    vault.seal(
      {
        name: `Checking ${accountId}`,
        type: 'bank',
        currency: { code: 'USD', scale: 2 },
      },
      oldContext(fileId, 'account', accountId),
    ),
  );
  db.prepare(
    'INSERT INTO financial_account_sources(file_id, provider, connection_id, external_id, account_id) VALUES (?, ?, ?, ?, ?)',
  ).run(fileId, 'plaid', itemId, 'plaid-account', accountId);
  const transactionId = `tx-${accountId}`;
  const transaction = {
    id: transactionId,
    accountId,
    source,
    externalId: 'purchase',
    date: '2026-11-11',
    amount: { code: 'USD', scale: 2, minor: '-1299' },
    description: `Purchase in ${fileId}`,
    status: 'posted',
    verification: 'verified',
    revision: 1,
    observedAt: now,
  };
  db.prepare(
    'INSERT INTO financial_transactions(file_id, id, account_id, actual_transaction_id, removal_acknowledged, payload) VALUES (?, ?, ?, ?, 0, ?)',
  ).run(
    fileId,
    transactionId,
    accountId,
    mapped ? `row-${accountId}` : null,
    vault.seal(transaction, oldContext(fileId, 'transaction', transactionId)),
  );
  db.prepare(
    'INSERT INTO financial_transaction_sources(file_id, provider, connection_id, external_id, transaction_id) VALUES (?, ?, ?, ?, ?)',
  ).run(fileId, 'plaid', itemId, 'purchase', transactionId);
  const observation = {
    externalId: 'purchase',
    version: 1,
    raw: { fixture: fileId },
  };
  db.prepare(
    'INSERT INTO financial_observations(file_id, provider, connection_id, external_id, version, transaction_id, digest, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    fileId,
    'plaid',
    itemId,
    'purchase',
    1,
    transactionId,
    'digest',
    vault.seal(
      observation,
      oldContext(fileId, 'observation', 'plaid', itemId, 'purchase', 1),
    ),
  );
}

function snapshot() {
  return JSON.stringify(
    db
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE name LIKE 'plaid_%' OR name LIKE 'financial_%' ORDER BY name",
      )
      .all()
      .concat(db.prepare('SELECT * FROM plaid_items').all())
      .concat(db.prepare('SELECT * FROM financial_accounts').all()),
  );
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY);
    CREATE TABLE files(id TEXT PRIMARY KEY, owner TEXT, deleted INTEGER NOT NULL DEFAULT 0);
    INSERT INTO users(id) VALUES ('ada'), ('bob');
    INSERT INTO files(id, owner) VALUES ('ada-home', 'ada'), ('ada-trip', 'ada'), ('bob-home', 'bob');
  `);
  createPlaidSchema(db);
  createFinancialSchema(db);
  addImportStartDate(db);
  addRemovalAcknowledged(db);
});
afterEach(() => db.close());

describe('moving bank data from budgets to users', () => {
  // Read through today's stores, after the next owner change (users to
  // their personal profiles) has run too.
  it("gives each budget's Items and records to its owner, readable under the owner's keys", () => {
    seedBudget('ada-home', 'item-home', true, 'checking');
    seedBudget('ada-trip', 'item-trip', false, 'travel');
    seedBudget('bob-home', 'item-bob', true, 'bob-checking');

    moveBankDataToUsers(db, key);
    moveBankDataToProfiles(db, key);
    // A later migration the store needs.
    addAccountBalances(db);
    addOpeningRows(db);
    addTransferTables(db);
    addRefundTables(db);
    addValuationRows(db);
    const profiles = createProfileService(db);
    const [adaProfile, bobProfile] = ['ada', 'bob'].map(user =>
      profiles.ensurePersonalProfile(user),
    );

    const plaid = createPlaidStore(db, key, 'sandbox');
    expect(
      plaid
        .list(adaProfile)
        .map(item => item.id)
        .sort(),
    ).toEqual(['item-home', 'item-trip']);
    expect(plaid.list(bobProfile).map(item => item.id)).toEqual(['item-bob']);
    expect(plaid.token(adaProfile, 'item-trip')).toBe('token-item-trip');
    expect(() => plaid.token(bobProfile, 'item-home')).toThrow(
      'plaid-item-not-found',
    );
    expect(plaid.item(adaProfile, 'item-home')).toMatchObject({
      cursor: 'cursor-item-home',
      revision: 3,
    });
    expect(plaid.records(adaProfile, 'item-home', 'account', 10, 0)).toEqual([
      { name: 'record-item-home' },
    ]);
    expect(
      db.prepare('SELECT count(*) AS n FROM plaid_link_sessions').get(),
    ).toEqual({ n: 0 });

    const ada = createFinancialStore(db, vault, adaProfile);
    expect(
      ada
        .accounts('ada-home')
        .map(acct => [acct.id, acct.actualFileId, acct.actualAccountId]),
    ).toEqual([
      ['checking', 'ada-home', 'actual-checking'],
      ['travel', null, null],
    ]);
    expect(ada.account('checking', 'ada-home').importStartDate).toBe(
      '2026-11-01',
    );
    expect(
      ada
        .transactions()
        .map(tx => tx.description)
        .sort(),
    ).toEqual(['Purchase in ada-home', 'Purchase in ada-trip']);
    expect(
      ada.history({ provider: 'plaid', connectionId: 'item-home' }, 'purchase'),
    ).toEqual([expect.objectContaining({ raw: { fixture: 'ada-home' } })]);
    expect(
      ada.resolveAccount(
        { provider: 'plaid', connectionId: 'item-trip' },
        'plaid-account',
      ).id,
    ).toBe('travel');
    // What the budget had recorded is kept, so the next sync writes nothing twice.
    expect(ada.projection('ada-home', 'USD').upserts).toEqual([
      expect.objectContaining({
        canonicalId: 'tx-checking',
        actualTransactionId: 'row-checking',
      }),
    ]);
    expect(
      createFinancialStore(db, vault, bobProfile)
        .transactions()
        .map(tx => tx.description),
    ).toEqual(['Purchase in bob-home']);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('changes nothing when a budget has no owner', () => {
    seedBudget('ada-home', 'item-home', true, 'checking');
    db.prepare("INSERT INTO files(id, owner) VALUES ('orphan', NULL)").run();
    seedBudget('orphan', 'item-orphan', false, 'orphan-account');
    const before = snapshot();

    expect(() => moveBankDataToUsers(db, key)).toThrow(
      'bank-data-owner-missing',
    );
    expect(snapshot()).toBe(before);
  });

  it('refuses to run inside an open transaction, where dropping tables would cascade, and keeps every row', () => {
    seedBudget('ada-home', 'item-home', true, 'checking');
    const before = snapshot();

    expect(() => db.transaction(() => moveBankDataToUsers(db, key))()).toThrow(
      'bank-data-migration-foreign-keys-on',
    );
    expect(snapshot()).toBe(before);
  });

  it('refuses to run without the encryption key when bank data is stored', () => {
    seedBudget('ada-home', 'item-home', true, 'checking');
    const before = snapshot();

    expect(() => moveBankDataToUsers(db, null)).toThrow('PLAID_ENCRYPTION_KEY');
    expect(() => moveBankDataToUsers(db, randomBytes(32))).toThrow();
    expect(snapshot()).toBe(before);
  });

  it('runs without a key on an empty server and round-trips the schema', () => {
    moveBankDataToUsers(db, null);
    const userSchema = snapshot();
    moveBankDataToBudgets(db);
    expect(snapshot()).not.toBe(userSchema);
    moveBankDataToUsers(db, null);
    expect(snapshot()).toBe(userSchema);
  });

  it('will not move user-owned data back to budgets', () => {
    seedBudget('ada-home', 'item-home', true, 'checking');
    moveBankDataToUsers(db, key);
    const before = snapshot();

    expect(() => moveBankDataToBudgets(db)).toThrow('cannot be moved back');
    expect(snapshot()).toBe(before);
  });

  it('reads the key only when it is a base64 32-byte value', () => {
    expect(readEncryptionKey({})).toBeNull();
    expect(
      readEncryptionKey({ PLAID_ENCRYPTION_KEY: key.toString('base64') }),
    ).toEqual(key);
    expect(() => readEncryptionKey({ PLAID_ENCRYPTION_KEY: 'short' })).toThrow(
      '32-byte',
    );
  });
});
