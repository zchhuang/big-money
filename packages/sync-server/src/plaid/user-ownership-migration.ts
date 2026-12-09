import type Database from 'better-sqlite3';

import {
  addImportStartDate,
  addRemovalAcknowledged,
  createFinancialSchema,
  USER_FINANCIAL_TABLES,
} from '#financial/schema';

import { createPlaidSchema, USER_PLAID_TABLES } from './schema';
import { createVault } from './vault';

// Moves Plaid Items and financial records from budget ownership to user
// ownership (docs/big-money/USER_ACCOUNTS.md). Each row goes to the owner of
// the budget it belonged to, and every ciphertext is re-sealed, because its
// authenticated context named the budget. One transaction: on any failure
// nothing changes.

type Row = Record<string, string | number | null>;

const PLAID_TABLES = ['plaid_items', 'plaid_link_sessions'];
const FINANCIAL_TABLES = [
  'financial_accounts',
  'financial_account_sources',
  'financial_transactions',
  'financial_transaction_sources',
  'financial_observations',
];

export function readEncryptionKey(env = process.env): Buffer | null {
  const encoded = env.PLAID_ENCRYPTION_KEY;
  if (!encoded) return null;
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) {
    throw new Error(
      'PLAID_ENCRYPTION_KEY must be a base64-encoded 32-byte key',
    );
  }
  return key;
}

// The contexts this migration sealed with. Later owners use their own, so
// these stay frozen here; profiles/ownership-migration.ts opens them.
export function sealContext(userId: string, ...parts: string[]) {
  return ['user', userId, ...parts].join(':');
}
export function financialContext(
  userId: string,
  ...parts: (string | number)[]
) {
  return JSON.stringify(['financial-user-v1', userId, ...parts]);
}

function oldFinancialContext(fileId: string, ...parts: (string | number)[]) {
  return JSON.stringify(['financial-v1', fileId, ...parts]);
}

// Creates `name_new` tables from a schema whose CREATE INDEX statements are
// run after the swap, so the new tables can sit beside the old ones.
function createBeside(db: Database.Database, schema: string) {
  const tables = schema
    .split(';')
    .map(statement => statement.trim())
    .filter(statement => statement.startsWith('CREATE TABLE'));
  for (const statement of tables) {
    db.exec(statement.replace(/^CREATE TABLE (\w+)/, 'CREATE TABLE $1_new'));
  }
  return schema
    .split(';')
    .map(statement => statement.trim())
    .filter(statement => statement.startsWith('CREATE INDEX'));
}

function swap(db: Database.Database, tables: string[], indexes: string[]) {
  for (const table of [...tables].reverse()) db.exec(`DROP TABLE ${table}`);
  for (const table of tables) {
    db.exec(`ALTER TABLE ${table}_new RENAME TO ${table}`);
  }
  for (const index of indexes) db.exec(index);
}

function count(db: Database.Database, table: string) {
  return (
    db.prepare<[], { n: number }>(`SELECT count(*) AS n FROM ${table}`).get()
      ?.n ?? 0
  );
}

function withoutForeignKeys(db: Database.Database, operation: () => void) {
  // Tables are rebuilt under their old names; with enforcement on, dropping
  // a parent table would cascade into the rows being kept. The pragma is a
  // no-op inside an open transaction, so check it took effect.
  db.pragma('foreign_keys = OFF');
  try {
    if (db.pragma('foreign_keys', { simple: true }) !== 0) {
      throw new Error('bank-data-migration-foreign-keys-on');
    }
    db.transaction(() => {
      operation();
      const violations = db.pragma('foreign_key_check') as unknown[];
      if (violations.length > 0) {
        throw new Error('bank-data-migration-foreign-key-violation');
      }
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

export function moveBankDataToUsers(db: Database.Database, key: Buffer | null) {
  const stored =
    count(db, 'plaid_items') +
    count(db, 'plaid_link_sessions') +
    FINANCIAL_TABLES.reduce((total, table) => total + count(db, table), 0);
  if (stored > 0 && !key) {
    throw new Error(
      'Set PLAID_ENCRYPTION_KEY to move stored bank data to its owner (docs/big-money/USER_ACCOUNTS.md)',
    );
  }
  const vault = key ? createVault(key) : null;
  function reseal(value: unknown, from: string, to: string) {
    if (!vault) throw new Error('bank-data-migration-needs-key');
    return vault.seal(vault.open(String(value), from), to);
  }

  withoutForeignKeys(db, () => {
    const owners = new Map<string, string>();
    function owner(fileId: unknown) {
      const id = String(fileId);
      const known = owners.get(id);
      if (known) return known;
      const row = db
        .prepare<[string], { owner: string | null }>(
          'SELECT owner FROM files WHERE id = ?',
        )
        .get(id);
      if (!row?.owner) throw new Error('bank-data-owner-missing');
      owners.set(id, row.owner);
      return row.owner;
    }
    const all = (sql: string) => db.prepare<[], Row>(sql).all();

    // Plaid: Items are rebuilt; records and events keep their rows and get
    // re-sealed payloads. Link sessions last minutes and are dropped.
    const plaidIndexes = createBeside(db, USER_PLAID_TABLES);
    const itemFile = new Map<string, string>();
    for (const item of all('SELECT * FROM plaid_items')) {
      const fileId = String(item.file_id);
      const userId = owner(fileId);
      const id = String(item.id);
      itemFile.set(id, fileId);
      db.prepare(
        'INSERT INTO plaid_items_new(id, user_id, environment, token, status, cursor, revision, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        id,
        userId,
        item.environment,
        reseal(
          item.token,
          `${fileId}:${id}:token`,
          sealContext(userId, id, 'token'),
        ),
        item.status,
        item.cursor,
        item.revision,
        reseal(
          item.metadata,
          `${fileId}:${id}:metadata`,
          sealContext(userId, id, 'metadata'),
        ),
        item.created_at,
        item.updated_at,
      );
    }
    function itemOwner(itemId: unknown) {
      const fileId = itemFile.get(String(itemId));
      if (!fileId) throw new Error('bank-data-item-missing');
      return { fileId, userId: owner(fileId) };
    }
    for (const record of all('SELECT * FROM plaid_records')) {
      const { fileId, userId } = itemOwner(record.item_id);
      const [itemId, kind, id] = [record.item_id, record.kind, record.id].map(
        String,
      );
      db.prepare(
        'UPDATE plaid_records SET payload = ? WHERE item_id = ? AND kind = ? AND id = ?',
      ).run(
        reseal(
          record.payload,
          `${fileId}:${itemId}:${kind}:${id}`,
          sealContext(userId, itemId, kind, id),
        ),
        itemId,
        kind,
        id,
      );
    }
    for (const event of all('SELECT * FROM plaid_webhook_events')) {
      const { fileId, userId } = itemOwner(event.item_id);
      const [itemId, id] = [event.item_id, event.id].map(String);
      db.prepare(
        'UPDATE plaid_webhook_events SET payload = ? WHERE id = ?',
      ).run(
        reseal(
          event.payload,
          `${fileId}:${itemId}:event:${id}`,
          sealContext(userId, itemId, 'event', id),
        ),
        id,
      );
    }
    db.exec('DROP INDEX IF EXISTS plaid_items_file');
    swap(db, PLAID_TABLES, plaidIndexes);

    // Financial: every table is rebuilt keyed by user. A mapped account
    // keeps its budget as the one it fills.
    createBeside(db, USER_FINANCIAL_TABLES);
    for (const row of all('SELECT * FROM financial_accounts')) {
      const fileId = String(row.file_id);
      const userId = owner(fileId);
      const id = String(row.id);
      db.prepare(
        'INSERT INTO financial_accounts_new(user_id, id, actual_file_id, actual_account_id, import_start_date, payload) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(
        userId,
        id,
        row.actual_account_id === null ? null : fileId,
        row.actual_account_id,
        row.import_start_date,
        reseal(
          row.payload,
          oldFinancialContext(fileId, 'account', id),
          financialContext(userId, 'account', id),
        ),
      );
    }
    for (const row of all('SELECT * FROM financial_account_sources')) {
      db.prepare(
        'INSERT INTO financial_account_sources_new(user_id, provider, connection_id, external_id, account_id) VALUES (?, ?, ?, ?, ?)',
      ).run(
        owner(row.file_id),
        row.provider,
        row.connection_id,
        row.external_id,
        row.account_id,
      );
    }
    for (const row of all('SELECT * FROM financial_transactions')) {
      const fileId = String(row.file_id);
      const userId = owner(fileId);
      const id = String(row.id);
      db.prepare(
        'INSERT INTO financial_transactions_new(user_id, id, account_id, actual_transaction_id, removal_acknowledged, payload) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(
        userId,
        id,
        row.account_id,
        row.actual_transaction_id,
        row.removal_acknowledged,
        reseal(
          row.payload,
          oldFinancialContext(fileId, 'transaction', id),
          financialContext(userId, 'transaction', id),
        ),
      );
    }
    for (const row of all('SELECT * FROM financial_transaction_sources')) {
      db.prepare(
        'INSERT INTO financial_transaction_sources_new(user_id, provider, connection_id, external_id, transaction_id) VALUES (?, ?, ?, ?, ?)',
      ).run(
        owner(row.file_id),
        row.provider,
        row.connection_id,
        row.external_id,
        row.transaction_id,
      );
    }
    for (const row of all('SELECT * FROM financial_observations')) {
      const fileId = String(row.file_id);
      const userId = owner(fileId);
      const parts = [
        String(row.provider),
        String(row.connection_id),
        String(row.external_id),
        Number(row.version),
      ];
      db.prepare(
        'INSERT INTO financial_observations_new(user_id, provider, connection_id, external_id, version, transaction_id, digest, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        userId,
        row.provider,
        row.connection_id,
        row.external_id,
        row.version,
        row.transaction_id,
        row.digest,
        reseal(
          row.payload,
          oldFinancialContext(fileId, 'observation', ...parts),
          financialContext(userId, 'observation', ...parts),
        ),
      );
    }
    swap(db, FINANCIAL_TABLES, []);
  });
}

// Back to budget-keyed tables. Only an empty store can go back: a user's
// records may come from several budgets and cannot be split again.
export function moveBankDataToBudgets(db: Database.Database) {
  const stored =
    count(db, 'plaid_items') +
    FINANCIAL_TABLES.reduce((total, table) => total + count(db, table), 0);
  if (stored > 0) {
    throw new Error(
      'Bank data is owned by users and cannot be moved back to budgets; remove it first',
    );
  }
  withoutForeignKeys(db, () => {
    db.exec(
      'DROP TABLE plaid_webhook_events; DROP TABLE plaid_link_sessions; DROP TABLE plaid_records; DROP TABLE plaid_items;',
    );
    for (const table of [...FINANCIAL_TABLES].reverse()) {
      db.exec(`DROP TABLE ${table}`);
    }
    createPlaidSchema(db);
    createFinancialSchema(db);
    addImportStartDate(db);
    addRemovalAcknowledged(db);
  });
}
