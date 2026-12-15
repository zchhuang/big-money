import type Database from 'better-sqlite3';

import type { FinancialRecord, RecordKind } from './models';
import { createVault } from './vault';

export type { FinancialRecord, RecordKind } from './models';

export type ItemRow = {
  id: string;
  profile_id: string;
  environment: string;
  token: string;
  status: string;
  cursor: string | null;
  revision: number;
  metadata: string;
  created_at: string;
  updated_at: string;
};
type LinkSession = {
  id: string;
  profile_id: string;
  link_token: string;
  expires_at: string;
  item_id: string | null;
  status: string;
};

// Binds each ciphertext to its owner, Item and record, so a value copied to
// another profile's row cannot be opened there.
export function sealContext(profileId: string, ...parts: string[]) {
  return ['profile', profileId, ...parts].join(':');
}

// ITEM webhooks that mean the user must act now, and those that warn the
// login will stop working soon (it still works). Others
// (WEBHOOK_UPDATE_ACKNOWLEDGED, NEW_ACCOUNTS_AVAILABLE, ...) leave the status
// alone.
const needsAttention = new Set([
  'ERROR',
  'USER_PERMISSION_REVOKED',
  'USER_ACCOUNT_REVOKED',
]);
const expiringSoon = new Set(['PENDING_EXPIRATION', 'PENDING_DISCONNECT']);
function itemStatus(code: string) {
  if (code === 'LOGIN_REPAIRED') return 'connected';
  if (expiringSoon.has(code)) return 'expiring';
  return needsAttention.has(code) ? 'attention_required' : null;
}

export function createPlaidStore(
  db: Database.Database,
  key: Buffer,
  environment: string,
) {
  const vault = createVault(key);
  function item(profileId: string, id: string): ItemRow {
    const row = db
      .prepare<unknown[], ItemRow>(
        'SELECT * FROM plaid_items WHERE id = ? AND profile_id = ? AND environment = ?',
      )
      .get(id, profileId, environment);
    if (!row) throw new Error('plaid-item-not-found');
    return row;
  }
  function writeRecord(
    profileId: string,
    itemId: string,
    record: FinancialRecord,
  ) {
    db.prepare(`INSERT INTO plaid_records(item_id, kind, id, account_id, payload, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(item_id, kind, id) DO UPDATE SET account_id=excluded.account_id, payload=excluded.payload, updated_at=excluded.updated_at`).run(
      itemId,
      record.kind,
      record.id,
      record.accountId ?? null,
      vault.seal(
        record.data,
        sealContext(profileId, itemId, record.kind, record.id),
      ),
      new Date().toISOString(),
    );
  }
  function readRecords(
    profileId: string,
    itemId: string,
    kind: RecordKind,
    page = { limit: -1, offset: 0 },
  ): { id: string; value: unknown; updatedAt: string }[] {
    return db
      .prepare<unknown[], { id: string; payload: string; updated_at: string }>(
        'SELECT id, payload, updated_at FROM plaid_records WHERE item_id = ? AND kind = ? ORDER BY id LIMIT ? OFFSET ?',
      )
      .all(itemId, kind, page.limit, page.offset)
      .map(row => ({
        id: row.id,
        updatedAt: row.updated_at,
        value: vault.open(
          row.payload,
          sealContext(profileId, itemId, kind, row.id),
        ),
      }));
  }
  return {
    item,
    token(profileId: string, id: string): string {
      const token = vault.open(
        item(profileId, id).token,
        sealContext(profileId, id, 'token'),
      );
      if (typeof token !== 'string') throw new Error('Invalid Plaid token');
      return token;
    },
    saveItem(profileId: string, id: string, token: string, metadata: unknown) {
      const existing = db
        .prepare<unknown[], { profile_id: string; environment: string }>(
          'SELECT profile_id, environment FROM plaid_items WHERE id = ?',
        )
        .get(id);
      if (
        existing &&
        (existing.profile_id !== profileId ||
          existing.environment !== environment)
      ) {
        throw new Error('plaid-item-conflict');
      }
      const now = new Date().toISOString();
      db.prepare(`INSERT INTO plaid_items(id, profile_id, environment, token, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET token=excluded.token, metadata=excluded.metadata, status='connected', updated_at=excluded.updated_at`).run(
        id,
        profileId,
        environment,
        vault.seal(token, sealContext(profileId, id, 'token')),
        vault.seal(metadata, sealContext(profileId, id, 'metadata')),
        now,
        now,
      );
    },
    /** Replaces the Item's metadata only; its status and token stay. */
    saveMetadata(profileId: string, id: string, metadata: unknown) {
      item(profileId, id);
      db.prepare(
        'UPDATE plaid_items SET metadata=?, updated_at=? WHERE id=? AND profile_id=? AND environment=?',
      ).run(
        vault.seal(metadata, sealContext(profileId, id, 'metadata')),
        new Date().toISOString(),
        id,
        profileId,
        environment,
      );
    },
    metadata(profileId: string, id: string): unknown {
      return vault.open(
        item(profileId, id).metadata,
        sealContext(profileId, id, 'metadata'),
      );
    },
    list(profileId: string) {
      const rows = db
        .prepare<unknown[], ItemRow>(
          'SELECT * FROM plaid_items WHERE profile_id = ? AND environment = ? ORDER BY created_at, id',
        )
        .all(profileId, environment);
      return rows.map(row => ({
        id: row.id,
        status: row.status,
        environment: row.environment,
        metadata: vault.open(
          row.metadata,
          sealContext(profileId, row.id, 'metadata'),
        ),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    },
    saveSession(
      id: string,
      profileId: string,
      token: string,
      expiresAt: string,
      itemId?: string,
    ) {
      db.prepare('DELETE FROM plaid_link_sessions WHERE expires_at < ?').run(
        new Date().toISOString(),
      );
      db.prepare(
        'INSERT INTO plaid_link_sessions(id, profile_id, link_token, expires_at, item_id) VALUES (?, ?, ?, ?, ?)',
      ).run(
        id,
        profileId,
        vault.seal(token, sealContext(profileId, id, 'link')),
        expiresAt,
        itemId ?? null,
      );
    },
    session(id: string, profileId: string) {
      const row = db
        .prepare<unknown[], LinkSession>(
          'SELECT * FROM plaid_link_sessions WHERE id = ? AND profile_id = ?',
        )
        .get(id, profileId);
      if (!row || row.expires_at <= new Date().toISOString()) {
        throw new Error('plaid-session-not-found');
      }
      const token = vault.open(
        row.link_token,
        sealContext(profileId, id, 'link'),
      );
      if (typeof token !== 'string') throw new Error('Invalid Link token');
      return { ...row, token };
    },
    bindSession(id: string, itemId: string) {
      db.prepare(
        "UPDATE plaid_link_sessions SET item_id = ?, status = 'exchanged' WHERE id = ?",
      ).run(itemId, id);
    },
    completeSession(id: string, itemId: string) {
      db.prepare(
        "UPDATE plaid_link_sessions SET item_id = ?, status = 'complete' WHERE id = ?",
      ).run(itemId, id);
    },
    apply(
      profileId: string,
      itemId: string,
      revision: number,
      records: FinancialRecord[],
      // A bare ID is a transaction's.
      removed: (string | { kind: RecordKind; id: string })[] = [],
      cursor?: string,
      replace: RecordKind[] = [],
    ) {
      db.transaction(() => {
        if (item(profileId, itemId).revision !== revision) {
          throw new Error('plaid-sync-conflict');
        }
        for (const kind of replace) {
          db.prepare(
            'DELETE FROM plaid_records WHERE item_id = ? AND kind = ?',
          ).run(itemId, kind);
        }
        for (const record of records) writeRecord(profileId, itemId, record);
        for (const entry of removed) {
          const { kind, id } =
            typeof entry === 'string'
              ? { kind: 'transaction', id: entry }
              : entry;
          db.prepare(
            'DELETE FROM plaid_records WHERE item_id = ? AND kind = ? AND id = ?',
          ).run(itemId, kind, id);
        }
        db.prepare(
          'UPDATE plaid_items SET cursor=COALESCE(?, cursor), revision=revision+1, updated_at=? WHERE id=?',
        ).run(cursor ?? null, new Date().toISOString(), itemId);
      })();
    },
    records(
      profileId: string,
      itemId: string,
      kind: RecordKind,
      limit: number,
      offset: number,
    ) {
      item(profileId, itemId);
      return readRecords(profileId, itemId, kind, { limit, offset }).map(
        record => record.value,
      );
    },
    // One consistent read of an Item's records for the financial module,
    // with the revision they belong to. The revision increases on every applied sync.
    // Every stored record of one kind, with its ID.
    entries(profileId: string, itemId: string, kind: RecordKind) {
      item(profileId, itemId);
      return readRecords(profileId, itemId, kind).map(({ id, value }) => ({
        id,
        value,
      }));
    },
    sourceSnapshot(profileId: string, itemId: string) {
      return db.transaction(() => ({
        revision: item(profileId, itemId).revision,
        accounts: readRecords(profileId, itemId, 'account'),
        transactions: readRecords(profileId, itemId, 'transaction'),
        securities: readRecords(profileId, itemId, 'security'),
        holdings: readRecords(profileId, itemId, 'holding'),
        investmentAccounts: readRecords(
          profileId,
          itemId,
          'investment_account',
        ),
        activity: readRecords(profileId, itemId, 'investment_transaction'),
        activityWindow: readRecords(profileId, itemId, 'activity_window'),
      }))();
    },
    remove(profileId: string, itemId: string) {
      item(profileId, itemId);
      db.transaction(() => {
        db.prepare('DELETE FROM plaid_records WHERE item_id = ?').run(itemId);
        db.prepare('DELETE FROM plaid_webhook_events WHERE item_id = ?').run(
          itemId,
        );
        db.prepare('DELETE FROM plaid_link_sessions WHERE item_id = ?').run(
          itemId,
        );
        db.prepare('DELETE FROM plaid_items WHERE id = ?').run(itemId);
      })();
    },
    event(
      id: string,
      itemId: string,
      type: string,
      code: string,
      data: unknown,
    ) {
      const row = db
        .prepare<unknown[], ItemRow>(
          'SELECT * FROM plaid_items WHERE id = ? AND environment = ?',
        )
        .get(itemId, environment);
      if (!row) return null;
      return db.transaction(() => {
        const result = db
          .prepare(
            'INSERT OR IGNORE INTO plaid_webhook_events(id, item_id, type, code, payload, received_at) VALUES (?, ?, ?, ?, ?, ?)',
          )
          .run(
            id,
            itemId,
            type,
            code,
            vault.seal(data, sealContext(row.profile_id, itemId, 'event', id)),
            new Date().toISOString(),
          );
        const isNew = result.changes > 0;
        const status = isNew && type === 'ITEM' ? itemStatus(code) : null;
        if (status) {
          db.prepare(
            'UPDATE plaid_items SET status=?, updated_at=? WHERE id=?',
          ).run(status, new Date().toISOString(), itemId);
        }
        return { profileId: row.profile_id, isNew };
      })();
    },
    /**
     * Every Item, split into this environment's and the others' (left from a
     * switch between Sandbox and Production), for startup scheduling.
     */
    connections(): Record<
      'current' | 'other',
      { profileId: string; itemId: string }[]
    > {
      const rows = db
        .prepare<
          unknown[],
          { profile_id: string; id: string; environment: string }
        >('SELECT profile_id, id, environment FROM plaid_items')
        .all();
      const pick = (current: boolean) =>
        rows
          .filter(row => (row.environment === environment) === current)
          .map(row => ({ profileId: row.profile_id, itemId: row.id }));
      return { current: pick(true), other: pick(false) };
    },
  };
}
/**
 * Whether a source an account came from is still connected, for the financial
 * module, which does not read Plaid's tables. Only Plaid's own can end here.
 */
export function plaidConnectionCheck(db: Database.Database, profileId: string) {
  const find = db.prepare<[string, string]>(
    'SELECT 1 FROM plaid_items WHERE profile_id = ? AND id = ?',
  );
  return (connection: { provider: string; connectionId: string }) =>
    connection.provider !== 'plaid' ||
    find.get(profileId, connection.connectionId) !== undefined;
}
export type PlaidStore = ReturnType<typeof createPlaidStore>;
