import { randomBytes } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyFinancialSchema } from '#financial/schema';
import { createFinancialStore } from '#financial/store';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { markAccountsGoneBeforeDating } from './account-seen-backfill';
import type { FinancialRecord } from './models';
import { applyPlaidSchema } from './schema';
import { createPlaidIngestion } from './source';
import { createPlaidStore } from './store';
import { createVault } from './vault';

const key = randomBytes(32);
const profileId = 'profile-a';
const itemId = 'item-checking';
let db: Database.Database;
let store: ReturnType<typeof createPlaidStore>;

function accountRecord(id: string): FinancialRecord {
  return JSON.parse(
    JSON.stringify({
      kind: 'account',
      id,
      accountId: id,
      data: {
        account_id: id,
        name: `Fixture ${id}`,
        type: 'depository',
        subtype: 'checking',
        balances: { iso_currency_code: 'USD', unofficial_currency_code: null },
      },
    }),
  );
}
function readAccounts(records: FinancialRecord[]) {
  store.apply(
    profileId,
    itemId,
    store.item(profileId, itemId).revision,
    records,
    [],
    undefined,
    ['account'],
  );
}
function collections() {
  return Object.fromEntries(
    createFinancialStore(db, createVault(key), profileId)
      .accountList()
      .map(account => [
        account.name,
        account.collections.map(({ seenAt, missing }) => ({ seenAt, missing })),
      ]),
  );
}
// As a server left things before collection dates were recorded: accounts
// ingested, then one dropped by Plaid and ingested again, all undated.
function ingestedBeforeDating() {
  const ingest = createPlaidIngestion(db, key, store);
  readAccounts([accountRecord('checking'), accountRecord('savings')]);
  ingest(profileId, itemId);
  readAccounts([accountRecord('checking')]);
  ingest(profileId, itemId);
  db.exec(
    'UPDATE financial_account_sources SET seen_version=NULL, seen_at=NULL; DELETE FROM financial_source_versions;',
  );
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', profileId);
  applyPlaidSchema(db);
  applyFinancialSchema(db);
  store = createPlaidStore(db, key, 'sandbox');
  store.saveItem(profileId, itemId, 'access-sandbox-fixture', {});
});
afterEach(() => db.close());

describe('marking accounts Plaid dropped before collection dates began', () => {
  it('flags an account Plaid no longer holds, and leaves the rest undated', () => {
    ingestedBeforeDating();
    expect(collections()).toEqual({
      'Fixture checking': [{ seenAt: null, missing: false }],
      'Fixture savings': [{ seenAt: null, missing: false }],
    });
    markAccountsGoneBeforeDating(db);
    markAccountsGoneBeforeDating(db);
    expect(collections()).toEqual({
      'Fixture checking': [{ seenAt: null, missing: false }],
      'Fixture savings': [{ seenAt: null, missing: true }],
    });
    // The next refresh dates the account still there; the gone one stays
    // flagged.
    createPlaidIngestion(db, key, store)(profileId, itemId);
    expect(collections()['Fixture checking']).toEqual([
      { seenAt: expect.any(String), missing: false },
    ]);
    expect(collections()['Fixture savings']).toEqual([
      { seenAt: null, missing: true },
    ]);
  });

  it('leaves the accounts of a removed Item alone', () => {
    ingestedBeforeDating();
    db.prepare('DELETE FROM plaid_items WHERE id=?').run(itemId);
    markAccountsGoneBeforeDating(db);
    expect(
      db
        .prepare('SELECT DISTINCT seen_version FROM financial_account_sources')
        .all(),
    ).toEqual([{ seen_version: null }]);
    expect(db.prepare('SELECT * FROM financial_source_versions').all()).toEqual(
      [],
    );
  });

  it('does nothing on a server that never set up Plaid', () => {
    const bare = new Database(':memory:');
    createOwnerTables(bare);
    applyFinancialSchema(bare);
    expect(() => markAccountsGoneBeforeDating(bare)).not.toThrow();
    bare.close();
  });
});
