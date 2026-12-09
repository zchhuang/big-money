import type Database from 'better-sqlite3';

import { financialContext } from '#financial/repository';
import {
  PROFILE_FINANCIAL_TABLES,
  USER_FINANCIAL_TABLES,
} from '#financial/schema';
import {
  PLAID_RECORD_TABLES,
  PROFILE_PLAID_TABLES,
  USER_PLAID_TABLES,
} from '#plaid/schema';
import { sealContext } from '#plaid/store';
import {
  financialContext as userFinancialContext,
  sealContext as userSealContext,
} from '#plaid/user-ownership-migration';
import { createVault } from '#plaid/vault';

import { profileHoldsBudget } from './repository';
import { createProfileSchema, dropProfileSchema } from './schema';
import { createProfileService } from './service';

// Moves Plaid Items and financial records from their user to that user's
// personal profile (docs/big-money/PROFILES.md), and a mapped account's budget
// and rows into per-budget link tables. Every ciphertext is re-sealed, because
// its authenticated context named the user. One transaction: on any failure
// nothing changes. Running it again on moved tables only backfills profiles.

type Row = Record<string, string | number | null>;

const OWNED_FINANCIAL_TABLES = [
  'financial_accounts',
  'financial_account_sources',
  'financial_transactions',
  'financial_transaction_sources',
  'financial_observations',
];
const LINK_TABLES = ['financial_account_links', 'financial_transaction_links'];

function statements(schema: string, kind: 'CREATE TABLE' | 'CREATE INDEX') {
  return schema
    .split(';')
    .map(statement => statement.trim())
    .filter(statement => statement.startsWith(kind));
}

// Creates `name_new` beside each table of the schema; returns its indexes,
// which are created after the swap.
function createBeside(db: Database.Database, schema: string) {
  for (const statement of statements(schema, 'CREATE TABLE')) {
    db.exec(statement.replace(/^CREATE TABLE (\w+)/, 'CREATE TABLE $1_new'));
  }
  return statements(schema, 'CREATE INDEX');
}

function swap(
  db: Database.Database,
  replaced: string[],
  added: string[],
  indexes: string[],
) {
  for (const table of [...replaced].reverse()) db.exec(`DROP TABLE ${table}`);
  for (const table of [...replaced, ...added]) {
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

function hasColumn(db: Database.Database, table: string, column: string) {
  return (db.pragma(`table_info(${table})`) as { name: string }[]).some(
    info => info.name === column,
  );
}

// SQLite's table-rebuild procedure: with foreign keys off, dropping and
// renaming tables cannot cascade into the rows being kept, and
// foreign_key_check proves the result before it commits.
// The pragma is a no-op inside an open transaction, so check it took effect
// before dropping anything.
function rebuild(db: Database.Database, operation: () => void) {
  db.pragma('foreign_keys = OFF');
  db.pragma('legacy_alter_table = ON');
  try {
    if (db.pragma('foreign_keys', { simple: true }) !== 0) {
      throw new Error('profile-migration-foreign-keys-on');
    }
    db.transaction(() => {
      operation();
      const violations = db.pragma('foreign_key_check') as unknown[];
      if (violations.length > 0) {
        throw new Error('profile-migration-foreign-key-violation');
      }
    })();
  } finally {
    db.pragma('legacy_alter_table = OFF');
    db.pragma('foreign_keys = ON');
  }
}

export function isMovedToProfiles(db: Database.Database) {
  return hasColumn(db, 'plaid_items', 'profile_id');
}

export function moveBankDataToProfiles(
  db: Database.Database,
  key: Buffer | null,
) {
  if (isMovedToProfiles(db)) {
    db.transaction(() => {
      createProfileSchema(db);
      createProfileService(db).backfillPersonalProfiles();
    })();
    return;
  }
  const stored =
    count(db, 'plaid_items') +
    OWNED_FINANCIAL_TABLES.reduce(
      (total, table) => total + count(db, table),
      0,
    );
  if (stored > 0 && !key) {
    throw new Error(
      'Set PLAID_ENCRYPTION_KEY to move stored bank data to profiles (docs/big-money/PROFILES.md)',
    );
  }
  const vault = key ? createVault(key) : null;
  function reseal(value: unknown, from: string, to: string) {
    if (!vault) throw new Error('profile-migration-needs-key');
    return vault.seal(vault.open(String(value), from), to);
  }

  rebuild(db, () => {
    createProfileSchema(db);
    const profiles = createProfileService(db);
    profiles.backfillPersonalProfiles();
    const byUser = new Map<string, string>();
    function profileOf(userId: unknown) {
      const id = String(userId);
      const known = byUser.get(id);
      if (known) return known;
      const profileId = profiles.ensurePersonalProfile(id);
      byUser.set(id, profileId);
      return profileId;
    }
    const all = (sql: string) => db.prepare<[], Row>(sql).all();
    const run = (sql: string, ...values: unknown[]) =>
      db.prepare(sql).run(...values);

    // Plaid: Items are rebuilt; records and events keep their rows and get
    // re-sealed payloads. Link sessions last minutes and are dropped.
    const plaidIndexes = createBeside(db, PROFILE_PLAID_TABLES);
    const itemOwner = new Map<string, { userId: string; profileId: string }>();
    for (const item of all('SELECT * FROM plaid_items')) {
      const userId = String(item.user_id);
      const profileId = profileOf(userId);
      const id = String(item.id);
      itemOwner.set(id, { userId, profileId });
      run(
        'INSERT INTO plaid_items_new(id, profile_id, environment, token, status, cursor, revision, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id,
        profileId,
        item.environment,
        reseal(
          item.token,
          userSealContext(userId, id, 'token'),
          sealContext(profileId, id, 'token'),
        ),
        item.status,
        item.cursor,
        item.revision,
        reseal(
          item.metadata,
          userSealContext(userId, id, 'metadata'),
          sealContext(profileId, id, 'metadata'),
        ),
        item.created_at,
        item.updated_at,
      );
    }
    function ownerOfItem(itemId: unknown) {
      const owner = itemOwner.get(String(itemId));
      if (!owner) throw new Error('profile-migration-item-missing');
      return owner;
    }
    for (const record of all('SELECT * FROM plaid_records')) {
      const { userId, profileId } = ownerOfItem(record.item_id);
      const [itemId, kind, id] = [record.item_id, record.kind, record.id].map(
        String,
      );
      run(
        'UPDATE plaid_records SET payload = ? WHERE item_id = ? AND kind = ? AND id = ?',
        reseal(
          record.payload,
          userSealContext(userId, itemId, kind, id),
          sealContext(profileId, itemId, kind, id),
        ),
        itemId,
        kind,
        id,
      );
    }
    for (const event of all('SELECT * FROM plaid_webhook_events')) {
      const { userId, profileId } = ownerOfItem(event.item_id);
      const [itemId, id] = [event.item_id, event.id].map(String);
      run(
        'UPDATE plaid_webhook_events SET payload = ? WHERE id = ?',
        reseal(
          event.payload,
          userSealContext(userId, itemId, 'event', id),
          sealContext(profileId, itemId, 'event', id),
        ),
        id,
      );
    }
    swap(db, ['plaid_items', 'plaid_link_sessions'], [], plaidIndexes);

    // Financial: owned tables are rebuilt keyed by profile. A mapped
    // account's budget becomes that budget's link, and so do its rows' budget
    // transaction ids and acknowledged removals.
    const financialIndexes = createBeside(db, PROFILE_FINANCIAL_TABLES);
    const accountBudget = new Map<string, string>();
    // Only a budget the profile holds keeps its mapping. A mapping into a
    // budget someone shared (user_access) or one since deleted could never
    // be read again, and would block the owner's own mapping; the account
    // waits there as unmapped instead.
    for (const row of all('SELECT * FROM financial_accounts')) {
      const userId = String(row.user_id);
      const profileId = profileOf(userId);
      const id = String(row.id);
      run(
        'INSERT INTO financial_accounts_new(profile_id, id, payload) VALUES (?, ?, ?)',
        profileId,
        id,
        reseal(
          row.payload,
          userFinancialContext(userId, 'account', id),
          financialContext(profileId, 'account', id),
        ),
      );
      const fileId =
        row.actual_file_id === null ? null : String(row.actual_file_id);
      if (
        fileId &&
        row.actual_account_id !== null &&
        profileHoldsBudget(db, profileId, fileId)
      ) {
        accountBudget.set(`${userId}\u0000${id}`, fileId);
        run(
          'INSERT INTO financial_account_links_new(file_id, profile_id, account_id, actual_account_id, import_start_date) VALUES (?, ?, ?, ?, ?)',
          fileId,
          profileId,
          id,
          row.actual_account_id,
          row.import_start_date,
        );
      }
    }
    for (const row of all('SELECT * FROM financial_account_sources')) {
      run(
        'INSERT INTO financial_account_sources_new(profile_id, provider, connection_id, external_id, account_id) VALUES (?, ?, ?, ?, ?)',
        profileOf(row.user_id),
        row.provider,
        row.connection_id,
        row.external_id,
        row.account_id,
      );
    }
    for (const row of all('SELECT * FROM financial_transactions')) {
      const userId = String(row.user_id);
      const profileId = profileOf(userId);
      const id = String(row.id);
      run(
        'INSERT INTO financial_transactions_new(profile_id, id, account_id, payload) VALUES (?, ?, ?, ?)',
        profileId,
        id,
        row.account_id,
        reseal(
          row.payload,
          userFinancialContext(userId, 'transaction', id),
          financialContext(profileId, 'transaction', id),
        ),
      );
      const fileId = accountBudget.get(
        `${userId}\u0000${String(row.account_id)}`,
      );
      if (
        fileId &&
        (row.actual_transaction_id !== null || row.removal_acknowledged === 1)
      ) {
        run(
          'INSERT INTO financial_transaction_links_new(file_id, profile_id, transaction_id, actual_transaction_id, removal_acknowledged) VALUES (?, ?, ?, ?, ?)',
          fileId,
          profileId,
          id,
          row.actual_transaction_id,
          row.removal_acknowledged,
        );
      }
    }
    for (const row of all('SELECT * FROM financial_transaction_sources')) {
      run(
        'INSERT INTO financial_transaction_sources_new(profile_id, provider, connection_id, external_id, transaction_id) VALUES (?, ?, ?, ?, ?)',
        profileOf(row.user_id),
        row.provider,
        row.connection_id,
        row.external_id,
        row.transaction_id,
      );
    }
    for (const row of all('SELECT * FROM financial_observations')) {
      const userId = String(row.user_id);
      const profileId = profileOf(userId);
      const parts = [
        String(row.provider),
        String(row.connection_id),
        String(row.external_id),
        Number(row.version),
      ];
      run(
        'INSERT INTO financial_observations_new(profile_id, provider, connection_id, external_id, version, transaction_id, digest, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        profileId,
        row.provider,
        row.connection_id,
        row.external_id,
        row.version,
        row.transaction_id,
        row.digest,
        reseal(
          row.payload,
          userFinancialContext(userId, 'observation', ...parts),
          financialContext(profileId, 'observation', ...parts),
        ),
      );
    }
    swap(db, OWNED_FINANCIAL_TABLES, LINK_TABLES, financialIndexes);
  });
}

// Back to user-keyed tables. Only an empty store can go back: a profile's
// links to several budgets do not fit one mapping per account.
export function moveBankDataToUsers(db: Database.Database) {
  if (!isMovedToProfiles(db)) return;
  const stored =
    count(db, 'plaid_items') +
    OWNED_FINANCIAL_TABLES.reduce(
      (total, table) => total + count(db, table),
      0,
    );
  if (stored > 0) {
    throw new Error(
      'Bank data is owned by profiles and cannot be moved back to users; remove it first',
    );
  }
  rebuild(db, () => {
    db.exec(
      'DROP TABLE plaid_webhook_events; DROP TABLE plaid_link_sessions; DROP TABLE plaid_records; DROP TABLE plaid_items;',
    );
    for (const table of [...OWNED_FINANCIAL_TABLES, ...LINK_TABLES].reverse()) {
      db.exec(`DROP TABLE ${table}`);
    }
    db.exec(USER_PLAID_TABLES + PLAID_RECORD_TABLES);
    db.exec(USER_FINANCIAL_TABLES);
    dropProfileSchema(db);
  });
}
