import type Database from 'better-sqlite3';

function hasTable(db: Database.Database, name: string) {
  return (
    db
      .prepare<[string], { name: string }>(
        "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
      )
      .all(name).length === 1
  );
}

/**
 * Collection dates (FINANCIAL_DATA.md, When each account was last
 * collected) start with the first batch after they were added, which never
 * carries an account Plaid had already dropped. That account would stay
 * undated and never flagged. This marks it as left out once: a Plaid account
 * source, still undated, whose Item is held but no longer has the account
 * record, gets version 0 (below any batch, whose version is the Item's
 * revision after a write) and its connection a version row. A removed
 * Item's accounts are left alone. Running it again changes nothing.
 */
export function markAccountsGoneBeforeDating(db: Database.Database) {
  if (
    !hasTable(db, 'plaid_items') ||
    !hasTable(db, 'plaid_records') ||
    !hasTable(db, 'financial_source_versions')
  ) {
    return;
  }
  db.transaction(() => {
    db.exec(`
      UPDATE financial_account_sources SET seen_version = 0
      WHERE provider = 'plaid' AND seen_version IS NULL
        AND EXISTS (
          SELECT 1 FROM plaid_items i
          WHERE i.id = financial_account_sources.connection_id
            AND i.profile_id = financial_account_sources.profile_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM plaid_records r
          WHERE r.item_id = financial_account_sources.connection_id
            AND r.kind = 'account'
            AND r.id = financial_account_sources.external_id
        );
      INSERT INTO financial_source_versions(profile_id, provider, connection_id, version)
        SELECT s.profile_id, 'plaid', s.connection_id, MAX(MAX(i.revision), 1)
        FROM financial_account_sources s
        JOIN plaid_items i ON i.id = s.connection_id AND i.profile_id = s.profile_id
        WHERE s.provider = 'plaid' AND s.seen_version = 0
        GROUP BY s.profile_id, s.connection_id
      ON CONFLICT(profile_id, provider, connection_id) DO NOTHING;
    `);
  })();
}
