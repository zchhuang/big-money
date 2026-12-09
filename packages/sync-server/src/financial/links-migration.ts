import type Database from 'better-sqlite3';

// Account links with and without UNIQUE(file_id, actual_account_id). Written
// out here, not taken from schema.ts, so the migration keeps doing what it
// did when the current schema moves on.
function linksTable(oneLinkPerActualAccount: boolean) {
  return `CREATE TABLE financial_account_links_new (
      file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      actual_account_id TEXT NOT NULL,
      import_start_date TEXT,
      PRIMARY KEY(file_id, profile_id, account_id),${
        oneLinkPerActualAccount
          ? '\n      UNIQUE(file_id, actual_account_id),'
          : ''
      }
      FOREIGN KEY(profile_id, account_id) REFERENCES financial_accounts(profile_id, id) ON DELETE CASCADE
    )`;
}

// SQLite cannot drop a table constraint, so the table is rebuilt in one
// transaction. Nothing references financial_account_links, so this needs no
// change to foreign-key enforcement.
function rebuild(db: Database.Database, oneLinkPerActualAccount: boolean) {
  db.exec(linksTable(oneLinkPerActualAccount));
  db.exec(
    `INSERT INTO financial_account_links_new(file_id, profile_id, account_id, actual_account_id, import_start_date)
     SELECT file_id, profile_id, account_id, actual_account_id, import_start_date FROM financial_account_links`,
  );
  db.exec('DROP TABLE financial_account_links');
  db.exec(
    'ALTER TABLE financial_account_links_new RENAME TO financial_account_links',
  );
}

// Several financial accounts may feed one Actual account in a budget; each
// financial account still has at most one link per budget.
export function allowSharedActualAccounts(db: Database.Database) {
  db.transaction(() => rebuild(db, false))();
}

// Going back to one financial account per Actual account keeps, for each
// Actual account, the link of the lowest profile and account ID. The others
// become unmapped; their financial records stay.
export function restoreOneLinkPerActualAccount(db: Database.Database) {
  return db.transaction(() => {
    const { changes } = db
      .prepare(
        `DELETE FROM financial_account_links WHERE rowid NOT IN (
           SELECT rowid FROM (
             SELECT rowid, row_number() OVER (
               PARTITION BY file_id, actual_account_id
               ORDER BY profile_id, account_id
             ) AS n FROM financial_account_links
           ) WHERE n = 1
         )`,
      )
      .run();
    rebuild(db, true);
    return { removed: changes };
  })();
}
