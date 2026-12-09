import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { addRemovalExcluded, dropRemovalExcluded } from './schema';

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
