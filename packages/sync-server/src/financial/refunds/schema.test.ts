import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PROFILE_FINANCIAL_TABLES } from '#financial/schema';
import { addPerson, createOwnerTables } from '#profiles/testing';

import { addRefundTables, dropRefundTables } from './schema';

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
      "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'financial_refund_%' ORDER BY name",
    )
    .all()
    .map(row => row.name);
}
function insert(id: string, purchaseId: string, inId: string, status: string) {
  db.prepare(
    "INSERT INTO financial_refund_matches(profile_id,id,kind,purchase_transaction_id,inflow_transaction_id,status,decided_by,revision,payload) VALUES ('profile-a',?,'refund',?,?,?,'automatic',1,'sealed')",
  ).run(id, purchaseId, inId, status);
}

describe('refund tables', () => {
  it('go up, down and up again beside existing transactions', () => {
    addRefundTables(db);
    addRefundTables(db);
    expect(tables()).toEqual([
      'financial_refund_applied',
      'financial_refund_matches',
    ]);
    dropRefundTables(db);
    dropRefundTables(db);
    expect(tables()).toEqual([]);
    addRefundTables(db);
    expect(tables()).toHaveLength(2);
    expect(
      db.prepare('SELECT COUNT(*) AS n FROM financial_transactions').get(),
    ).toEqual({ n: 3 });
  });

  it('keep an inflow in one live match and a pair in one row, but let a purchase be paid back several times', () => {
    addRefundTables(db);
    insert('a', 'out', 'in', 'linked');
    expect(() => insert('b', 'other', 'in', 'proposed')).toThrow(/UNIQUE/);
    expect(() => insert('c', 'out', 'in', 'rejected')).toThrow(/UNIQUE/);
    // Several inflows may pay back one purchase.
    insert('d', 'out', 'other', 'proposed');
    db.prepare(
      "UPDATE financial_refund_matches SET status='rejected' WHERE id='a'",
    ).run();
    insert('e', 'other', 'in', 'proposed');
    expect(
      db.prepare('SELECT id FROM financial_refund_matches ORDER BY id').all(),
    ).toEqual([{ id: 'a' }, { id: 'd' }, { id: 'e' }]);
  });
});
