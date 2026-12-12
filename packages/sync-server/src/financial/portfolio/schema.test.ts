import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PROFILE_FINANCIAL_TABLES } from '#financial/schema';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { addPortfolioTables, dropPortfolioTables } from './schema';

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
