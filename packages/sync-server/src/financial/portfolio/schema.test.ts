import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PROFILE_FINANCIAL_TABLES } from '#financial/schema';
import { addPerson, createOwnerTables } from '#profiles/testing';

import {
  addActivityMissing,
  addPortfolioTables,
  addValuationRows,
  dropActivityMissing,
  dropPortfolioTables,
  dropValuationRows,
} from './schema';

const PORTFOLIO_TABLES = [
  'portfolio_activity',
  'portfolio_activity_sources',
  'portfolio_holding_snapshots',
  'portfolio_securities',
  'portfolio_security_sources',
];

// A database as the profiles migration left it, before portfolio tables.
let db: Database.Database;
beforeEach(() => {
  db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  createOwnerTables(db);
  addPerson(db, 'user-a', 'profile-a');
  db.exec(PROFILE_FINANCIAL_TABLES);
  db.prepare(
    "INSERT INTO financial_accounts(profile_id,id,payload) VALUES ('profile-a','account','sealed')",
  ).run();
});
afterEach(() => db.close());

function portfolioTables() {
  return db
    .prepare<[], { name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'portfolio_%' ORDER BY name",
    )
    .all()
    .map(row => row.name);
}
function accountCount() {
  return db.prepare('SELECT COUNT(*) AS n FROM financial_accounts').get();
}

describe('portfolio migration', () => {
  it('adds the tables beside existing accounts, and is harmless to repeat', () => {
    addPortfolioTables(db);
    addPortfolioTables(db);
    expect(portfolioTables()).toEqual(PORTFOLIO_TABLES);
    expect(accountCount()).toEqual({ n: 1 });
  });

  it('goes back down and up again, leaving accounts alone', () => {
    addPortfolioTables(db);
    dropPortfolioTables(db);
    dropPortfolioTables(db);
    expect(portfolioTables()).toEqual([]);
    addPortfolioTables(db);
    expect(portfolioTables()).toEqual(PORTFOLIO_TABLES);
    expect(accountCount()).toEqual({ n: 1 });
  });
});

describe('activity missing migration', () => {
  function columns() {
    return db
      .prepare<[], { name: string }>(
        "SELECT name FROM pragma_table_info('portfolio_activity_sources') WHERE name LIKE 'missing_%' ORDER BY name",
      )
      .all()
      .map(row => row.name);
  }
  // The table as the portfolio migration built it before these columns.
  function asFirstReleased() {
    addPortfolioTables(db);
    db.exec(
      'ALTER TABLE portfolio_activity_sources DROP COLUMN missing_at; ALTER TABLE portfolio_activity_sources DROP COLUMN missing_version;',
    );
    db.exec(
      "INSERT INTO portfolio_activity(profile_id,id,account_id,date,payload) VALUES ('profile-a','act','account','2026-12-01','sealed');" +
        "INSERT INTO portfolio_activity_sources(profile_id,provider,connection_id,external_id,activity_id,version,digest) VALUES ('profile-a','p','c','x','act',1,'d');",
    );
  }

  it('adds the columns to an existing table, keeps its rows, and is harmless to repeat', () => {
    asFirstReleased();
    addActivityMissing(db);
    addActivityMissing(db);
    expect(columns()).toEqual(['missing_at', 'missing_version']);
    expect(
      db
        .prepare('SELECT missing_version FROM portfolio_activity_sources')
        .all(),
    ).toEqual([{ missing_version: null }]);
  });

  it('is a no-op on tables built with the columns, and goes down and up again', () => {
    addPortfolioTables(db);
    addActivityMissing(db);
    expect(columns()).toEqual(['missing_at', 'missing_version']);
    dropActivityMissing(db);
    dropActivityMissing(db);
    expect(columns()).toEqual([]);
    addActivityMissing(db);
    expect(columns()).toEqual(['missing_at', 'missing_version']);
  });
});

describe('valuation rows migration', () => {
  it('goes up, down and up again, and the rows go with their account', () => {
    addValuationRows(db);
    addValuationRows(db);
    dropValuationRows(db);
    expect(portfolioTables()).not.toContain('portfolio_valuation_rows');
    addValuationRows(db);
    expect(portfolioTables()).toContain('portfolio_valuation_rows');
    db.exec(
      "INSERT INTO files(id, owner, deleted) VALUES ('budget', 'user-a', 0)",
    );
    db.prepare(
      "INSERT INTO portfolio_valuation_rows VALUES ('budget','profile-a','account','2026-12','row-1')",
    ).run();
    // One budget row holds one valuation row.
    expect(() =>
      db
        .prepare(
          "INSERT INTO portfolio_valuation_rows VALUES ('budget','profile-a','account','2026-11','row-1')",
        )
        .run(),
    ).toThrow(/UNIQUE/);
    db.exec("DELETE FROM financial_accounts WHERE id='account'");
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM portfolio_valuation_rows').get(),
    ).toEqual({ n: 0 });
  });
});
