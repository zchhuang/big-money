import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { addValuationRows } from '#financial/portfolio/schema';
import { addRefundTables } from '#financial/refunds/schema';
import {
  addAccountBalances,
  addOpeningRows,
  USER_FINANCIAL_TABLES,
} from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { addTransferTables } from '#financial/transfers/schema';
import { PLAID_RECORD_TABLES, USER_PLAID_TABLES } from '#plaid/schema';
import { createPlaidStore } from '#plaid/store';
import {
  financialContext as userFinancialContext,
  sealContext as userSealContext,
} from '#plaid/user-ownership-migration';
import { createVault } from '#plaid/vault';

import {
  moveBankDataToProfiles,
  moveBankDataToUsers,
} from './ownership-migration';
import { createProfileService } from './service';

const key = randomBytes(32);
const vault = createVault(key);
let db: Database.Database;

// A server as user accounts left it: Ada's Item feeds an account mapped into
// her home budget, with one written row and one acknowledged removal; she
// also has an unmapped account. Bob has an Item of his own. Cy has no bank
// data.
function seedUser(
  userId: string,
  itemId: string,
  accountId: string,
  mapping: { fileId: string; actualAccountId: string } | null,
) {
  const run = (sql: string, ...values: unknown[]) =>
    db.prepare(sql).run(...values);
  const at = '2026-11-12T12:00:00Z';
  run(
    'INSERT INTO plaid_items(id, user_id, environment, token, metadata, cursor, revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 2, ?, ?)',
    itemId,
    userId,
    'sandbox',
    vault.seal(`token-${itemId}`, userSealContext(userId, itemId, 'token')),
    vault.seal({ name: itemId }, userSealContext(userId, itemId, 'metadata')),
    `cursor-${itemId}`,
    at,
    at,
  );
  run(
    'INSERT INTO plaid_records(item_id, kind, id, account_id, payload, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    itemId,
    'account',
    'plaid-account',
    'plaid-account',
    vault.seal(
      { record: itemId },
      userSealContext(userId, itemId, 'account', 'plaid-account'),
    ),
    at,
  );
  run(
    'INSERT INTO plaid_webhook_events(id, item_id, type, code, payload, received_at) VALUES (?, ?, ?, ?, ?, ?)',
    `event-${itemId}`,
    itemId,
    'ITEM',
    'ERROR',
    vault.seal(
      { event: itemId },
      userSealContext(userId, itemId, 'event', `event-${itemId}`),
    ),
    at,
  );
  run(
    'INSERT INTO plaid_link_sessions(id, user_id, link_token, expires_at) VALUES (?, ?, ?, ?)',
    `session-${itemId}`,
    userId,
    'sealed-link',
    '2999-01-01T00:00:00Z',
  );
  run(
    'INSERT INTO financial_accounts(user_id, id, actual_file_id, actual_account_id, import_start_date, payload) VALUES (?, ?, ?, ?, ?, ?)',
    userId,
    accountId,
    mapping?.fileId ?? null,
    mapping?.actualAccountId ?? null,
    mapping ? '2026-11-01' : null,
    vault.seal(
      { name: accountId, type: 'bank', currency: { code: 'USD', scale: 2 } },
      userFinancialContext(userId, 'account', accountId),
    ),
  );
  run(
    'INSERT INTO financial_account_sources(user_id, provider, connection_id, external_id, account_id) VALUES (?, ?, ?, ?, ?)',
    userId,
    'plaid',
    itemId,
    'plaid-account',
    accountId,
  );
  for (const [tx, actualId, acknowledged, status] of [
    [`${accountId}-written`, `row-${accountId}`, 0, 'posted'],
    [`${accountId}-removed`, null, 1, 'removed'],
  ] as const) {
    run(
      'INSERT INTO financial_transactions(user_id, id, account_id, actual_transaction_id, removal_acknowledged, payload) VALUES (?, ?, ?, ?, ?, ?)',
      userId,
      tx,
      accountId,
      actualId,
      acknowledged,
      vault.seal(
        {
          id: tx,
          accountId,
          externalId: tx,
          source: { provider: 'plaid', connectionId: itemId },
          version: 1,
          observedAt: at,
          date: '2026-11-11',
          amount: { code: 'USD', scale: 2, minor: '-1299' },
          description: `Purchase ${tx}`,
          status,
          verification: 'verified',
          settlement: 'posted',
        },
        userFinancialContext(userId, 'transaction', tx),
      ),
    );
    run(
      'INSERT INTO financial_transaction_sources(user_id, provider, connection_id, external_id, transaction_id) VALUES (?, ?, ?, ?, ?)',
      userId,
      'plaid',
      itemId,
      tx,
      tx,
    );
    run(
      'INSERT INTO financial_observations(user_id, provider, connection_id, external_id, version, transaction_id, digest, payload) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
      userId,
      'plaid',
      itemId,
      tx,
      tx,
      `digest-${tx}`,
      vault.seal(
        { externalId: tx, raw: { fixture: tx } },
        userFinancialContext(userId, 'observation', 'plaid', itemId, tx, 1),
      ),
    );
  }
}

function snapshot() {
  return JSON.stringify(
    db
      .prepare('SELECT type, name, sql FROM sqlite_master ORDER BY name')
      .all()
      .concat(db.prepare('SELECT * FROM plaid_items ORDER BY id').all())
      .concat(db.prepare('SELECT * FROM plaid_records ORDER BY id').all())
      .concat(
        db.prepare('SELECT * FROM financial_transactions ORDER BY id').all(),
      ),
  );
}
function profileOf(userId: string) {
  return db
    .prepare<[string], { id: string }>(
      'SELECT id FROM profiles WHERE personal_user_id = ?',
    )
    .get(userId)?.id;
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE files(id TEXT PRIMARY KEY, owner TEXT, deleted INTEGER NOT NULL DEFAULT 0);
    INSERT INTO users(id) VALUES ('ada'), ('bob'), ('cy');
    INSERT INTO files(id, owner) VALUES ('ada-home', 'ada'), ('ada-trip', 'ada');
  `);
  db.exec(USER_PLAID_TABLES + PLAID_RECORD_TABLES + USER_FINANCIAL_TABLES);
});
afterEach(() => db.close());

describe('moving bank data from users to profiles', () => {
  it("gives each user's data to their personal profile and each mapping to its budget's links", () => {
    seedUser('ada', 'item-ada', 'checking', {
      fileId: 'ada-home',
      actualAccountId: 'actual-checking',
    });
    db.prepare(
      "INSERT INTO financial_accounts(user_id, id, payload) VALUES ('ada', 'travel', ?)",
    ).run(
      vault.seal(
        { name: 'travel', type: 'bank', currency: { code: 'USD', scale: 2 } },
        userFinancialContext('ada', 'account', 'travel'),
      ),
    );
    seedUser('bob', 'item-bob', 'bob-checking', null);

    moveBankDataToProfiles(db, key);
    // A later migration the store needs.
    addAccountBalances(db);
    addOpeningRows(db);
    addTransferTables(db);
    addRefundTables(db);
    addValuationRows(db);

    const [ada, bob, cy] = ['ada', 'bob', 'cy'].map(profileOf);
    expect(new Set([ada, bob, cy]).size).toBe(3);
    expect(cy).toBeDefined();
    const plaid = createPlaidStore(db, key, 'sandbox');
    expect(plaid.list(String(ada))).toEqual([
      expect.objectContaining({
        id: 'item-ada',
        metadata: { name: 'item-ada' },
      }),
    ]);
    expect(plaid.token(String(ada), 'item-ada')).toBe('token-item-ada');
    expect(() => plaid.token(String(bob), 'item-ada')).toThrow(
      'plaid-item-not-found',
    );
    expect(plaid.records(String(ada), 'item-ada', 'account', 10, 0)).toEqual([
      { record: 'item-ada' },
    ]);
    expect(plaid.item(String(ada), 'item-ada')).toMatchObject({
      cursor: 'cursor-item-ada',
      revision: 2,
    });
    expect(
      db.prepare('SELECT count(*) AS n FROM plaid_link_sessions').get(),
    ).toEqual({ n: 0 });

    const adaStore = createFinancialStore(db, vault, String(ada));
    expect(
      adaStore
        .accounts('ada-home')
        .map(acct => [acct.id, acct.actualAccountId, acct.importStartDate]),
    ).toEqual([
      ['checking', 'actual-checking', '2026-11-01'],
      ['travel', null, null],
    ]);
    // The other budget has no links of its own yet.
    expect(
      adaStore.accounts('ada-trip').map(acct => acct.actualAccountId),
    ).toEqual([null, null]);
    const plan = adaStore.projection('ada-home', 'USD');
    expect(plan.upserts).toEqual([
      expect.objectContaining({
        canonicalId: 'checking-written',
        actualTransactionId: 'row-checking',
      }),
    ]);
    expect(plan.deletions).toEqual([
      expect.objectContaining({
        canonicalId: 'checking-removed',
        removalAcknowledged: true,
      }),
    ]);
    expect(
      adaStore.history(
        { provider: 'plaid', connectionId: 'item-ada' },
        'checking-written',
      ),
    ).toEqual([
      expect.objectContaining({ raw: { fixture: 'checking-written' } }),
    ]);
    expect(
      createFinancialStore(db, vault, String(bob))
        .transactions()
        .map(tx => tx.id),
    ).toEqual(['bob-checking-removed', 'bob-checking-written']);
    // Re-sealed: the user's old context no longer opens the values.
    const payload = db
      .prepare<[], { payload: string }>(
        "SELECT payload FROM financial_accounts WHERE id = 'checking'",
      )
      .get()?.payload;
    expect(() =>
      vault.open(
        String(payload),
        userFinancialContext('ada', 'account', 'checking'),
      ),
    ).toThrow();
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('keeps a mapping only in a budget the profile holds, dropping ones into shared or deleted budgets', () => {
    db.exec("INSERT INTO files(id, owner, deleted) VALUES ('cy-old', 'cy', 1)");
    seedUser('ada', 'item-ada', 'checking', {
      fileId: 'ada-home',
      actualAccountId: 'actual-checking',
    });
    // Bob mapped into Ada's budget through Actual's file sharing, onto the
    // same Actual account; Cy's budget has since been deleted.
    seedUser('bob', 'item-bob', 'bob-checking', {
      fileId: 'ada-home',
      actualAccountId: 'actual-checking',
    });
    seedUser('cy', 'item-cy', 'cy-checking', {
      fileId: 'cy-old',
      actualAccountId: 'actual-cy',
    });

    moveBankDataToProfiles(db, key);

    const [ada, bob, cy] = ['ada', 'bob', 'cy'].map(profileOf);
    expect(
      db
        .prepare(
          'SELECT file_id, profile_id, account_id FROM financial_account_links',
        )
        .all(),
    ).toEqual([
      { file_id: 'ada-home', profile_id: ada, account_id: 'checking' },
    ]);
    expect(
      db
        .prepare('SELECT DISTINCT profile_id FROM financial_transaction_links')
        .all(),
    ).toEqual([{ profile_id: ada }]);
    // Their records stay, unmapped.
    for (const profile of [bob, cy]) {
      expect(
        createFinancialStore(db, vault, String(profile)).transactions(),
      ).toHaveLength(2);
    }
  });

  it('runs again without change, only giving new users a profile', () => {
    seedUser('ada', 'item-ada', 'checking', {
      fileId: 'ada-home',
      actualAccountId: 'actual-checking',
    });
    moveBankDataToProfiles(db, key);
    const once = snapshot();
    const adaProfile = profileOf('ada');

    db.prepare("INSERT INTO users(id) VALUES ('dee')").run();
    moveBankDataToProfiles(db, null);

    // Tables and owned rows are untouched.
    expect(snapshot()).toBe(once);
    expect(profileOf('ada')).toBe(adaProfile);
    expect(profileOf('dee')).toBeDefined();
  });

  it('changes nothing when a value cannot be opened', () => {
    seedUser('ada', 'item-ada', 'checking', null);
    db.prepare(
      "UPDATE financial_observations SET payload = ? WHERE external_id = 'checking-removed'",
    ).run(vault.seal({ tampered: true }, 'some-other-context'));
    const before = snapshot();

    expect(() => moveBankDataToProfiles(db, key)).toThrow();

    expect(snapshot()).toBe(before);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('refuses to run inside an open transaction, where dropping tables would cascade, and keeps every row', () => {
    seedUser('ada', 'item-ada', 'checking', null);
    const before = snapshot();

    expect(() =>
      db.transaction(() => moveBankDataToProfiles(db, key))(),
    ).toThrow('profile-migration-foreign-keys-on');
    expect(snapshot()).toBe(before);
  });

  it('refuses to run without the right key when bank data is stored', () => {
    seedUser('ada', 'item-ada', 'checking', null);
    const before = snapshot();

    expect(() => moveBankDataToProfiles(db, null)).toThrow(
      'PLAID_ENCRYPTION_KEY',
    );
    expect(() => moveBankDataToProfiles(db, randomBytes(32))).toThrow();
    expect(snapshot()).toBe(before);
  });

  it('runs without a key on an empty server and round-trips the schema', () => {
    const userSchema = snapshot();
    moveBankDataToProfiles(db, null);
    const profileSchema = snapshot();
    expect(profileSchema).not.toBe(userSchema);
    moveBankDataToUsers(db);
    expect(snapshot()).toBe(userSchema);
    moveBankDataToProfiles(db, null);
    expect(snapshot()).toBe(profileSchema);
  });

  it('will not move profile-owned data back to users', () => {
    seedUser('ada', 'item-ada', 'checking', null);
    moveBankDataToProfiles(db, key);
    const before = snapshot();

    expect(() => moveBankDataToUsers(db)).toThrow('cannot be moved back');
    expect(snapshot()).toBe(before);
  });
});

describe('personal profiles', () => {
  it('gives each person exactly one, and none to someone who does not exist', () => {
    moveBankDataToProfiles(db, null);
    const profiles = createProfileService(db);
    const first = profiles.ensurePersonalProfile('ada');
    expect(profiles.ensurePersonalProfile('ada')).toBe(first);
    expect(() => profiles.ensurePersonalProfile('nobody')).toThrow(
      'profile-user-not-found',
    );
    expect(
      db
        .prepare("SELECT role FROM profile_members WHERE user_id = 'ada'")
        .all(),
    ).toEqual([{ role: 'owner' }]);
  });

  it("resolves a request only to the user's own profiles, and only while they are enabled", () => {
    moveBankDataToProfiles(db, null);
    const profiles = createProfileService(db);
    const [ada, bob] = ['ada', 'bob'].map(user =>
      profiles.ensurePersonalProfile(user),
    );
    expect(profiles.resolveProfile('ada')).toBe(ada);
    expect(profiles.resolveProfile('ada', ada)).toBe(ada);
    expect(profiles.resolveProfile('ada', bob)).toBeNull();
    expect(profiles.resolveProfile('ada', 'not-a-uuid')).toBeNull();
    expect(profiles.resolveProfile('nobody')).toBeNull();
    expect(profiles.isActive(ada)).toBe(true);

    db.prepare("UPDATE users SET enabled = 0 WHERE id = 'ada'").run();
    expect(profiles.resolveProfile('ada', ada)).toBeNull();
    expect(profiles.isActive(ada)).toBe(false);
    expect(profiles.isActive(bob)).toBe(true);
  });

  it("holds a budget only for its owner's personal profile, while it is not deleted", () => {
    moveBankDataToProfiles(db, null);
    const profiles = createProfileService(db);
    const [ada, bob] = ['ada', 'bob'].map(user =>
      profiles.ensurePersonalProfile(user),
    );
    expect(profiles.holdsBudget(ada, 'ada-home')).toBe(true);
    expect(profiles.holdsBudget(bob, 'ada-home')).toBe(false);
    expect(profiles.holdsBudget(ada, 'missing')).toBe(false);
    db.prepare("UPDATE files SET deleted = 1 WHERE id = 'ada-home'").run();
    expect(profiles.holdsBudget(ada, 'ada-home')).toBe(false);
  });
});
