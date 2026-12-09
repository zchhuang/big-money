import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { addPerson, createOwnerTables } from '#profiles/testing';

import {
  allowSharedActualAccounts,
  restoreOneLinkPerActualAccount,
} from './links-migration';
import { applyFinancialSchema } from './schema';

let db: Database.Database;

// The links table as the profiles migration left it: one financial account
// per Actual account in a budget.
const ONE_PER_ACTUAL_ACCOUNT = `
  CREATE TABLE financial_account_links (
    file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
    profile_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    actual_account_id TEXT NOT NULL,
    import_start_date TEXT,
    PRIMARY KEY(file_id, profile_id, account_id),
    UNIQUE(file_id, actual_account_id),
    FOREIGN KEY(profile_id, account_id) REFERENCES financial_accounts(profile_id, id) ON DELETE CASCADE
  );`;

function link(accountId: string, actualId: string, start: string | null) {
  db.prepare(
    "INSERT INTO financial_account_links(file_id,profile_id,account_id,actual_account_id,import_start_date) VALUES ('budget-a','profile-a',?,?,?)",
  ).run(accountId, actualId, start);
}

function links() {
  return db
    .prepare(
      'SELECT account_id, actual_account_id, import_start_date FROM financial_account_links ORDER BY account_id',
    )
    .all();
}

beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a', ['budget-a']);
  applyFinancialSchema(db);
  db.exec('DROP TABLE financial_account_links');
  db.exec(ONE_PER_ACTUAL_ACCOUNT);
  for (const id of ['account-1', 'account-2']) {
    db.prepare(
      "INSERT INTO financial_accounts(profile_id,id,payload) VALUES ('profile-a',?,'sealed')",
    ).run(id);
  }
});
afterEach(() => db.close());

describe('several financial accounts per Actual account', () => {
  it('keeps every link and then accepts a second account on the same Actual account', () => {
    link('account-1', 'actual-checking', '2026-11-01');
    expect(() => link('account-2', 'actual-checking', null)).toThrow(/UNIQUE/);

    allowSharedActualAccounts(db);

    expect(links()).toEqual([
      {
        account_id: 'account-1',
        actual_account_id: 'actual-checking',
        import_start_date: '2026-11-01',
      },
    ]);
    link('account-2', 'actual-checking', null);
    expect(links()).toHaveLength(2);
    // Still one link per financial account in a budget.
    expect(() => link('account-2', 'actual-savings', null)).toThrow(
      /UNIQUE|PRIMARY/,
    );
    // Still removed with its account.
    db.prepare("DELETE FROM financial_accounts WHERE id='account-2'").run();
    expect(links()).toHaveLength(1);
  });

  it('runs again without harm', () => {
    link('account-1', 'actual-checking', null);
    allowSharedActualAccounts(db);
    allowSharedActualAccounts(db);
    link('account-2', 'actual-checking', null);
    expect(links()).toHaveLength(2);
  });

  it("going back keeps the budget holder's link over another profile's leftover", () => {
    allowSharedActualAccounts(db);
    // profile-0 sorts first but no longer holds budget-a.
    addPerson(db, 'user-0', 'profile-0');
    db.prepare(
      "INSERT INTO financial_accounts(profile_id,id,payload) VALUES ('profile-0','account-0','sealed')",
    ).run();
    db.prepare(
      "INSERT INTO financial_account_links(file_id,profile_id,account_id,actual_account_id) VALUES ('budget-a','profile-0','account-0','actual-checking')",
    ).run();
    link('account-2', 'actual-checking', null);

    expect(restoreOneLinkPerActualAccount(db)).toEqual({ removed: 1 });

    expect(links()).toEqual([
      {
        account_id: 'account-2',
        actual_account_id: 'actual-checking',
        import_start_date: null,
      },
    ]);
  });

  it('going back keeps the first link of each Actual account and reports the rest', () => {
    allowSharedActualAccounts(db);
    link('account-1', 'actual-checking', null);
    link('account-2', 'actual-checking', null);

    expect(restoreOneLinkPerActualAccount(db)).toEqual({ removed: 1 });

    expect(links()).toEqual([
      {
        account_id: 'account-1',
        actual_account_id: 'actual-checking',
        import_start_date: null,
      },
    ]);
    expect(() => link('account-2', 'actual-checking', null)).toThrow(/UNIQUE/);

    // And up again.
    allowSharedActualAccounts(db);
    link('account-2', 'actual-checking', null);
    expect(links()).toHaveLength(2);
  });
});
