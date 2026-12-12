import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PROFILE_FINANCIAL_TABLES } from '#financial/schema';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { addTransferTables, dropTransferTables } from './schema';

// A database as the earlier migrations left it, with three transactions.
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
  for (const id of ['out', 'in', 'other']) {
    db.prepare(
      "INSERT INTO financial_transactions(profile_id,id,account_id,payload) VALUES ('profile-a',?,'account','sealed')",
    ).run(id);
  }
});
afterEach(() => db.close());

function tables() {
  return db
    .prepare<[], { name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'financial_transfer_%' ORDER BY name",
    )
    .all()
    .map(row => row.name);
}
function insert(id: string, outId: string, inId: string, status: string) {
  db.prepare(
    "INSERT INTO financial_transfer_matches(profile_id,id,out_transaction_id,in_transaction_id,status,decided_by,revision,payload) VALUES ('profile-a',?,?,?,?,'automatic',1,'sealed')",
  ).run(id, outId, inId, status);
}

describe('transfer tables', () => {
  it('go up, down and up again beside existing transactions', () => {
    addTransferTables(db);
    addTransferTables(db);
    expect(tables()).toEqual([
      'financial_transfer_applied',
      'financial_transfer_matches',
    ]);
    dropTransferTables(db);
    dropTransferTables(db);
    expect(tables()).toEqual([]);
    addTransferTables(db);
    expect(tables()).toHaveLength(2);
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM financial_transactions').get(),
    ).toEqual({ n: 3 });
  });

  it('keep a transaction in one live match, and a pair in one row', () => {
    addTransferTables(db);
    insert('a', 'out', 'in', 'linked');
    expect(() => insert('b', 'out', 'other', 'proposed')).toThrow(/UNIQUE/);
    expect(() => insert('c', 'out', 'in', 'rejected')).toThrow(/UNIQUE/);
    // A side of a rejected or dissolved match is free for another.
    insert('d', 'other', 'in', 'dissolved');
    db.prepare(
      "UPDATE financial_transfer_matches SET status='rejected' WHERE id='a'",
    ).run();
    insert('e', 'out', 'other', 'proposed');
    expect(
      db.prepare('SELECT id FROM financial_transfer_matches ORDER BY id').all(),
    ).toEqual([{ id: 'a' }, { id: 'd' }, { id: 'e' }]);
  });
});
