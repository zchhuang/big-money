import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { addPerson, createOwnerTables } from '#profiles/testing';

import {
  addAccountSeen,
  addRemovalExcluded,
  dropAccountSeen,
  dropRemovalExcluded,
  PROFILE_FINANCIAL_TABLES,
} from './schema';

// The link table as it shipped before removal_excluded, with one row.
let db: Database.Database;
beforeEach(() => {
  db = new Database(':memory:');
  db.exec(`CREATE TABLE financial_transaction_links (
    file_id TEXT NOT NULL,
    profile_id TEXT NOT NULL,
    transaction_id TEXT NOT NULL,
    actual_transaction_id TEXT,
    removal_acknowledged INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(file_id, profile_id, transaction_id)
  )`);
  db.prepare(
    "INSERT INTO financial_transaction_links VALUES ('budget', 'profile', 'tx', 'row', 1)",
  ).run();
});
afterEach(() => db.close());

function rows() {
  return db.prepare('SELECT * FROM financial_transaction_links').all();
}

describe('removal_excluded migration', () => {
  it('adds the column with existing links not excluded, and is harmless to repeat', () => {
    addRemovalExcluded(db);
    addRemovalExcluded(db);
    expect(rows()).toEqual([
      {
        file_id: 'budget',
        profile_id: 'profile',
        transaction_id: 'tx',
        actual_transaction_id: 'row',
        removal_acknowledged: 1,
        removal_excluded: 0,
      },
    ]);
  });

  it('goes back down and up again keeping the links', () => {
    addRemovalExcluded(db);
    dropRemovalExcluded(db);
    dropRemovalExcluded(db);
    expect(rows()).toEqual([
      expect.not.objectContaining({ removal_excluded: expect.anything() }),
    ]);
    addRemovalExcluded(db);
    expect(rows()).toEqual([
      expect.objectContaining({
        actual_transaction_id: 'row',
        removal_excluded: 0,
      }),
    ]);
  });
});

describe('account seen migration', () => {
  // A database as the earlier migrations left it, with one account source.
  let sources: Database.Database;
  beforeEach(() => {
    sources = new Database(':memory:');
    sources.pragma('foreign_keys = ON');
    createOwnerTables(sources);
    addPerson(sources, 'user-a', 'profile-a');
    sources.exec(PROFILE_FINANCIAL_TABLES);
    sources
      .prepare(
        "INSERT INTO financial_accounts(profile_id,id,payload) VALUES ('profile-a','account','sealed')",
      )
      .run();
    sources
      .prepare(
        "INSERT INTO financial_account_sources(profile_id,provider,connection_id,external_id,account_id) VALUES ('profile-a','plaid','item','external','account')",
      )
      .run();
  });
  afterEach(() => sources.close());

  function columns() {
    return sources
      .prepare<[], { name: string }>(
        "SELECT name FROM pragma_table_info('financial_account_sources') ORDER BY cid",
      )
      .all()
      .map(row => row.name);
  }

  function hasVersionsTable() {
    return (
      sources
        .prepare(
          "SELECT name FROM sqlite_master WHERE name='financial_source_versions'",
        )
        .all().length === 1
    );
  }

  it('goes up, down and up again, keeping existing sources undated', () => {
    addAccountSeen(sources);
    addAccountSeen(sources);
    expect(columns()).toEqual([
      'profile_id',
      'provider',
      'connection_id',
      'external_id',
      'account_id',
      'seen_version',
      'seen_at',
    ]);
    dropAccountSeen(sources);
    dropAccountSeen(sources);
    expect(columns()).not.toContain('seen_version');
    expect(columns()).not.toContain('seen_at');
    expect(hasVersionsTable()).toBe(false);
    // A half-applied earlier run, with only the first column, completes.
    sources.exec(
      'ALTER TABLE financial_account_sources ADD COLUMN seen_version INTEGER;',
    );
    addAccountSeen(sources);
    expect(columns()).toContain('seen_at');
    expect(hasVersionsTable()).toBe(true);
    expect(
      sources
        .prepare(
          'SELECT account_id, seen_version, seen_at FROM financial_account_sources',
        )
        .all(),
    ).toEqual([{ account_id: 'account', seen_version: null, seen_at: null }]);
  });
});
