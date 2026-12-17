import type { AccountCollection } from '@actual-app/core/types/models';
import type Database from 'better-sqlite3';

import { BUDGET_HOLDERS_SQL, profileHoldsBudget } from '#profiles/repository';

import type {
  AccountBalance,
  AccountDefinition,
  AccountEntry,
  DailyBalance,
  FinancialAccount,
  FinancialTransaction,
  MappingSnapshot,
  Observation,
  Source,
  StoredAccountBalance,
  StoredAccountDefinition,
  StoredFinancialTransaction,
  Vault,
} from './models';

type AccountRow = {
  id: string;
  payload: string;
  actual_account_id: string | null;
  import_start_date: string | null;
};
type TransactionRow = {
  id: string;
  payload: string;
  actual_transaction_id: string | null;
  removal_acknowledged: 0 | 1;
  removal_excluded: 0 | 1;
};

// Binds each ciphertext to its owning profile and record. Earlier owners'
// contexts are frozen in the migrations that re-sealed them.
export function financialContext(
  profileId: string,
  ...parts: (string | number)[]
) {
  return JSON.stringify(['financial-profile-v1', profileId, ...parts]);
}

// A budget's links to an account or transaction are read with it; reads for no
// budget (null) see none.
const ACCOUNT_SELECT = `SELECT a.id,a.payload,l.actual_account_id,l.import_start_date
  FROM financial_accounts a
  LEFT JOIN financial_account_links l ON l.file_id=? AND l.profile_id=a.profile_id AND l.account_id=a.id`;
const TRANSACTION_SELECT = `SELECT t.id,t.payload,l.actual_transaction_id,COALESCE(l.removal_acknowledged,0) AS removal_acknowledged,COALESCE(l.removal_excluded,0) AS removal_excluded
  FROM financial_transactions t
  LEFT JOIN financial_transaction_links l ON l.file_id=? AND l.profile_id=t.profile_id AND l.transaction_id=t.id`;

// SQL, encryption, and profile scoping only. The service owns financial
// decisions. Calls that take a fileId act on that budget's links only.
// A budget's link rows belong to the profile that holds it. Once its owner
// changes, links of any other profile can never be read again, and would hold
// their Actual accounts and rows against the new owner. Call this in the same
// transaction as the owner change, for each budget it moved. A deleted budget
// keeps its holder's links.
export function dropFormerHolderLinks(db: Database.Database, fileId: string) {
  for (const table of [
    'financial_account_links',
    'financial_transaction_links',
    'financial_accounts_left_out',
  ]) {
    db.prepare(
      `DELETE FROM ${table}
       WHERE file_id = ? AND profile_id NOT IN (${BUDGET_HOLDERS_SQL})`,
    ).run(fileId, fileId);
  }
}

function onUniqueConflict<T>(reason: string, write: () => T): T {
  try {
    return write();
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      error.code === 'SQLITE_CONSTRAINT_UNIQUE'
    ) {
      throw new Error(reason);
    }
    throw error;
  }
}

export function createFinancialRepository(
  db: Database.Database,
  vault: Vault,
  profileId: string,
) {
  function context(...parts: (string | number)[]) {
    return financialContext(profileId, ...parts);
  }
  function open<T>(ciphertext: string, ...parts: (string | number)[]): T {
    // Only this repository writes these authenticated, encrypted typed records.
    return vault.open(ciphertext, context(...parts)) as T;
  }
  // Filled again: the choice to leave it out is over.
  function forgetLeftOut(fileId: string, accountId: string) {
    db.prepare(
      'DELETE FROM financial_accounts_left_out WHERE file_id=? AND profile_id=? AND account_id=?',
    ).run(fileId, profileId, accountId);
  }
  // Which connections each account came from: provider and connection ID
  // only, never the provider's own account ID.
  function connectionsOf(accountId: string | null) {
    const rows = db
      .prepare<
        unknown[],
        { account_id: string; provider: string; connection_id: string }
      >(
        `SELECT DISTINCT account_id, provider, connection_id
         FROM financial_account_sources
         WHERE profile_id=? AND (? IS NULL OR account_id=?)
         ORDER BY provider, connection_id`,
      )
      .all(profileId, accountId, accountId);
    const byAccount = new Map<string, FinancialAccount['connections']>();
    for (const row of rows) {
      const list = byAccount.get(row.account_id) ?? [];
      list.push({ provider: row.provider, connectionId: row.connection_id });
      byAccount.set(row.account_id, list);
    }
    return byAccount;
  }
  // One unseal per account: the account the app sees (without what only the
  // server keeps, such as the fingerprint) and its stored definition.
  function accountEntry(
    fileId: string | null,
    connections: Map<string, FinancialAccount['connections']>,
  ) {
    return (row: AccountRow): AccountEntry => {
      const definition = open<StoredAccountDefinition>(
        row.payload,
        'account',
        row.id,
      );
      const { name, type, currency } = definition;
      return {
        definition,
        account: {
          name,
          type,
          currency,
          id: row.id,
          actualFileId: row.actual_account_id === null ? null : fileId,
          actualAccountId: row.actual_account_id,
          importStartDate: row.import_start_date,
          connections: connections.get(row.id) ?? [],
        },
      };
    };
  }
  function entryOf(id: string, fileId: string | null) {
    const row = db
      .prepare<unknown[], AccountRow>(
        `${ACCOUNT_SELECT} WHERE a.profile_id=? AND a.id=?`,
      )
      .get(fileId, profileId, id);
    return row ? accountEntry(fileId, connectionsOf(id))(row) : undefined;
  }
  function entries(fileId: string | null) {
    return db
      .prepare<unknown[], AccountRow>(
        `${ACCOUNT_SELECT} WHERE a.profile_id=? ORDER BY a.id`,
      )
      .all(fileId, profileId)
      .map(accountEntry(fileId, connectionsOf(null)));
  }
  function transactionValue(row: TransactionRow): StoredFinancialTransaction {
    return {
      value: open<FinancialTransaction>(row.payload, 'transaction', row.id),
      actualTransactionId: row.actual_transaction_id,
      removalAcknowledged: row.removal_acknowledged === 1,
      removalExcluded: row.removal_excluded === 1,
    };
  }
  return {
    // An active budget of this profile.
    holdsBudget(fileId: string) {
      return profileHoldsBudget(db, profileId, fileId);
    },
    atomic<T>(operation: () => T): T {
      return db.transaction(operation)();
    },
    account(id: string, fileId: string | null = null) {
      return entryOf(id, fileId)?.account;
    },
    accounts(fileId: string | null = null) {
      return entries(fileId).map(entry => entry.account);
    },
    accountEntry(id: string, fileId: string | null = null) {
      return entryOf(id, fileId);
    },
    accountEntries(fileId: string | null = null) {
      return entries(fileId);
    },
    // The accounts mapped in a budget; SQL only, nothing unsealed.
    mappedAccountIds(fileId: string) {
      return db
        .prepare<unknown[], { account_id: string }>(
          'SELECT account_id FROM financial_account_links WHERE file_id=? AND profile_id=? ORDER BY account_id',
        )
        .all(fileId, profileId)
        .map(row => row.account_id);
    },
    accountSource(source: Source, externalId: string) {
      return db
        .prepare<unknown[], { account_id: string }>(
          'SELECT account_id FROM financial_account_sources WHERE profile_id=? AND provider=? AND connection_id=? AND external_id=?',
        )
        .get(profileId, source.provider, source.connectionId, externalId)
        ?.account_id;
    },
    // One account's stored definition.
    definition(id: string) {
      const row = db
        .prepare<unknown[], { payload: string }>(
          'SELECT payload FROM financial_accounts WHERE profile_id=? AND id=?',
        )
        .get(profileId, id);
      if (!row) throw new Error('financial-account-not-found');
      return open<StoredAccountDefinition>(row.payload, 'account', id);
    },
    // Seals an account's stored definition again, changed.
    updateDefinition(id: string, definition: StoredAccountDefinition) {
      db.prepare(
        'UPDATE financial_accounts SET payload=? WHERE profile_id=? AND id=?',
      ).run(vault.seal(definition, context('account', id)), profileId, id);
    },
    insertAccount(id: string, definition: AccountDefinition) {
      db.prepare(
        'INSERT INTO financial_accounts(profile_id,id,payload) VALUES (?,?,?)',
      ).run(profileId, id, vault.seal(definition, context('account', id)));
    },
    // A batch at `version` carried this account, fetched at `seenAt` (null:
    // carried but rejected, so its date stays). An older batch arriving late
    // changes nothing.
    markAccountSeen(
      source: Source,
      externalId: string,
      version: number,
      seenAt: string | null,
    ) {
      db.prepare(
        `UPDATE financial_account_sources
         SET seen_version=?, seen_at=COALESCE(?, seen_at)
         WHERE profile_id=? AND provider=? AND connection_id=? AND external_id=?
           AND (seen_version IS NULL OR seen_version <= ?)`,
      ).run(
        version,
        seenAt,
        profileId,
        source.provider,
        source.connectionId,
        externalId,
        version,
      );
    },
    // The newest batch version ingested from a connection.
    recordSourceVersion(source: Source, version: number) {
      db.prepare(
        `INSERT INTO financial_source_versions(profile_id,provider,connection_id,version)
         VALUES (?,?,?,?)
         ON CONFLICT(profile_id,provider,connection_id)
         DO UPDATE SET version=MAX(version, excluded.version)`,
      ).run(profileId, source.provider, source.connectionId, version);
    },
    // Each account's collection through each of its connections: when the
    // provider last returned it, and whether that connection's newest batch
    // left it out.
    accountCollections(): Map<string, AccountCollection[]> {
      const rows = db
        .prepare<
          [string],
          {
            account_id: string;
            provider: string;
            connection_id: string;
            seen_version: number | null;
            seen_at: string | null;
            latest: number | null;
          }
        >(
          `SELECT s.account_id, s.provider, s.connection_id, s.seen_version,
             s.seen_at, v.version AS latest
           FROM financial_account_sources s
           LEFT JOIN financial_source_versions v
             ON v.profile_id=s.profile_id AND v.provider=s.provider
               AND v.connection_id=s.connection_id
           WHERE s.profile_id=?
           ORDER BY s.provider, s.connection_id`,
        )
        .all(profileId);
      const result = new Map<string, AccountCollection[]>();
      for (const row of rows) {
        const list = result.get(row.account_id) ?? [];
        let entry = list.find(
          item =>
            item.provider === row.provider &&
            item.connectionId === row.connection_id,
        );
        if (!entry) {
          entry = {
            provider: row.provider,
            connectionId: row.connection_id,
            seenAt: null,
            missing: true,
          };
          list.push(entry);
        }
        if (
          row.seen_at !== null &&
          (entry.seenAt === null ||
            Date.parse(row.seen_at) > Date.parse(entry.seenAt))
        ) {
          entry.seenAt = row.seen_at;
        }
        // Undated rows (from before this was recorded) prove nothing missing.
        if (
          row.seen_version === null ||
          row.latest === null ||
          row.seen_version >= row.latest
        ) {
          entry.missing = false;
        }
        result.set(row.account_id, list);
      }
      return result;
    },
    insertAccountSource(source: Source, externalId: string, id: string) {
      db.prepare(
        'INSERT OR IGNORE INTO financial_account_sources(profile_id,provider,connection_id,external_id,account_id) VALUES (?,?,?,?,?)',
      ).run(profileId, source.provider, source.connectionId, externalId, id);
    },
    mapAccount(
      fileId: string,
      id: string,
      actualId: string,
      importStartDate: string | null,
    ) {
      db.prepare(
        `INSERT INTO financial_account_links(file_id,profile_id,account_id,actual_account_id,import_start_date) VALUES (?,?,?,?,?)
         ON CONFLICT(file_id,profile_id,account_id) DO UPDATE SET actual_account_id=excluded.actual_account_id, import_start_date=excluded.import_start_date`,
      ).run(fileId, profileId, id, actualId, importStartDate);
      forgetLeftOut(fileId, id);
    },
    leaveOut(fileId: string, id: string) {
      db.prepare(
        'INSERT OR IGNORE INTO financial_accounts_left_out(file_id,profile_id,account_id) VALUES (?,?,?)',
      ).run(fileId, profileId, id);
    },
    // The accounts this budget leaves out, and every account a live budget
    // of this profile fills an account from or leaves out.
    accountDecisions(fileId: string | null) {
      const rows = db
        .prepare<
          [string, string],
          { file_id: string; account_id: string; left_out: 0 | 1 }
        >(
          `SELECT d.file_id, d.account_id, d.left_out FROM (
             SELECT file_id, account_id, 0 AS left_out
             FROM financial_account_links WHERE profile_id=?
             UNION ALL
             SELECT file_id, account_id, 1 AS left_out
             FROM financial_accounts_left_out WHERE profile_id=?
           ) d JOIN files f ON f.id=d.file_id AND f.deleted=0`,
        )
        .all(profileId, profileId);
      return {
        leftOut: new Set(
          rows
            .filter(row => row.left_out === 1 && row.file_id === fileId)
            .map(row => row.account_id),
        ),
        decided: new Set(rows.map(row => row.account_id)),
      };
    },
    // This budget's link to the account and to each of its transactions, in
    // one go. Rows already in the budget stay there as the user's own.
    // Except the links of `pendingRemovals`: transactions the source removed
    // while mapped whose removal this budget has not applied yet. Those stay,
    // so the removal still deletes the row once the account is mapped again.
    // An excluded removal's link goes: it is excluded again on the next map.
    unmapAccount(
      fileId: string,
      id: string,
      pendingRemovals: readonly string[],
    ) {
      db.prepare(
        'DELETE FROM financial_account_links WHERE file_id=? AND profile_id=? AND account_id=?',
      ).run(fileId, profileId, id);
      db.prepare(
        `DELETE FROM financial_transaction_links
         WHERE file_id=? AND profile_id=? AND transaction_id IN (
           SELECT id FROM financial_transactions WHERE profile_id=? AND account_id=?
         ) AND NOT (
           removal_acknowledged=0 AND removal_excluded=0
           AND transaction_id IN (SELECT value FROM json_each(?))
         )`,
      ).run(fileId, profileId, profileId, id, JSON.stringify(pendingRemovals));
    },
    // One account's mapping in this budget, exactly as stored, so a
    // replacement can be undone byte for byte. Undefined when not mapped.
    mappingSnapshot(fileId: string, id: string): MappingSnapshot | undefined {
      const link = db
        .prepare<
          unknown[],
          {
            actual_account_id: string;
            import_start_date: string | null;
            opening_transaction_id: string | null;
          }
        >(
          `SELECT actual_account_id, import_start_date, opening_transaction_id
           FROM financial_account_links WHERE file_id=? AND profile_id=? AND account_id=?`,
        )
        .get(fileId, profileId, id);
      if (!link) return undefined;
      const transactions = db
        .prepare<
          unknown[],
          {
            transaction_id: string;
            actual_transaction_id: string | null;
            removal_acknowledged: number;
            removal_excluded: number;
          }
        >(
          `SELECT l.transaction_id, l.actual_transaction_id,
             l.removal_acknowledged, l.removal_excluded
           FROM financial_transaction_links l
           JOIN financial_transactions t
             ON t.profile_id=l.profile_id AND t.id=l.transaction_id
           WHERE l.file_id=? AND l.profile_id=? AND t.account_id=?
           ORDER BY l.transaction_id`,
        )
        .all(fileId, profileId, id);
      return {
        actualAccountId: link.actual_account_id,
        importStartDate: link.import_start_date,
        openingTransactionId: link.opening_transaction_id,
        transactions: transactions.map(row => ({
          transactionId: row.transaction_id,
          actualTransactionId: row.actual_transaction_id,
          removalAcknowledged: row.removal_acknowledged,
          removalExcluded: row.removal_excluded,
        })),
      };
    },
    // Puts back a mapping `mappingSnapshot` read: the account's link and
    // every transaction link, replacing any it has now. Only this
    // profile's transactions of that account are written.
    restoreMapping(fileId: string, id: string, snapshot: MappingSnapshot) {
      db.prepare(
        `INSERT INTO financial_account_links(file_id,profile_id,account_id,actual_account_id,import_start_date,opening_transaction_id) VALUES (?,?,?,?,?,?)
         ON CONFLICT(file_id,profile_id,account_id) DO UPDATE SET actual_account_id=excluded.actual_account_id, import_start_date=excluded.import_start_date, opening_transaction_id=excluded.opening_transaction_id`,
      ).run(
        fileId,
        profileId,
        id,
        snapshot.actualAccountId,
        snapshot.importStartDate,
        snapshot.openingTransactionId,
      );
      forgetLeftOut(fileId, id);
      const restore = db.prepare(
        `INSERT INTO financial_transaction_links(file_id,profile_id,transaction_id,actual_transaction_id,removal_acknowledged,removal_excluded)
         SELECT ?,?,t.id,?,?,? FROM financial_transactions t
         WHERE t.profile_id=? AND t.id=? AND t.account_id=?
         ON CONFLICT(file_id,profile_id,transaction_id) DO UPDATE SET actual_transaction_id=excluded.actual_transaction_id, removal_acknowledged=excluded.removal_acknowledged, removal_excluded=excluded.removal_excluded`,
      );
      for (const row of snapshot.transactions) {
        restore.run(
          fileId,
          profileId,
          row.actualTransactionId,
          row.removalAcknowledged,
          row.removalExcluded,
          profileId,
          row.transactionId,
          id,
        );
      }
    },
    // One account's transactions, read with this budget's links.
    accountTransactions(fileId: string, accountId: string) {
      return db
        .prepare<unknown[], TransactionRow>(
          `${TRANSACTION_SELECT} WHERE t.profile_id=? AND t.account_id=? ORDER BY t.id`,
        )
        .all(fileId, profileId, accountId)
        .map(transactionValue);
    },
    transactionRecord(id: string, fileId: string | null = null) {
      const row = db
        .prepare<unknown[], TransactionRow>(
          `${TRANSACTION_SELECT} WHERE t.profile_id=? AND t.id=?`,
        )
        .get(fileId, profileId, id);
      return row ? transactionValue(row) : undefined;
    },
    transactions(fileId: string | null = null) {
      return db
        .prepare<unknown[], TransactionRow>(
          `${TRANSACTION_SELECT} WHERE t.profile_id=? ORDER BY t.id`,
        )
        .all(fileId, profileId)
        .map(transactionValue);
    },
    // Every transaction this source has reported, whatever its current status.
    transactionsForSource(source: Source): FinancialTransaction[] {
      return db
        .prepare<unknown[], { id: string; payload: string }>(
          `SELECT id,payload FROM financial_transactions
           WHERE profile_id=? AND id IN (
             SELECT transaction_id FROM financial_transaction_sources
             WHERE profile_id=? AND provider=? AND connection_id=?)
           ORDER BY id`,
        )
        .all(profileId, profileId, source.provider, source.connectionId)
        .map(row =>
          open<FinancialTransaction>(row.payload, 'transaction', row.id),
        );
    },
    transactionSource(source: Source, externalId: string) {
      return db
        .prepare<unknown[], { transaction_id: string }>(
          'SELECT transaction_id FROM financial_transaction_sources WHERE profile_id=? AND provider=? AND connection_id=? AND external_id=?',
        )
        .get(profileId, source.provider, source.connectionId, externalId)
        ?.transaction_id;
    },
    insertTransactionSource(source: Source, externalId: string, id: string) {
      db.prepare(
        'INSERT OR IGNORE INTO financial_transaction_sources(profile_id,provider,connection_id,external_id,transaction_id) VALUES (?,?,?,?,?)',
      ).run(profileId, source.provider, source.connectionId, externalId, id);
    },
    observationVersion(source: Source, externalId: string, version: number) {
      return db
        .prepare<unknown[], { transactionId: string; digest: string }>(
          'SELECT transaction_id AS transactionId,digest FROM financial_observations WHERE profile_id=? AND provider=? AND connection_id=? AND external_id=? AND version=?',
        )
        .get(
          profileId,
          source.provider,
          source.connectionId,
          externalId,
          version,
        );
    },
    // `first_seen_at` is written on insert only: a later version of the
    // same transaction never makes it new again.
    saveTransaction(value: FinancialTransaction) {
      db.prepare(`INSERT INTO financial_transactions(profile_id,id,account_id,payload,first_seen_at) VALUES (?,?,?,?,?)
        ON CONFLICT(profile_id,id) DO UPDATE SET payload=excluded.payload`).run(
        profileId,
        value.id,
        value.accountId,
        vault.seal(value, context('transaction', value.id)),
        new Date().toISOString(),
      );
    },
    // Connections that have delivered at least one transaction.
    connectionsWithTransactions() {
      return db
        .prepare<unknown[], { provider: string; connectionId: string }>(
          `SELECT DISTINCT provider, connection_id AS connectionId
           FROM financial_transaction_sources WHERE profile_id=?`,
        )
        .all(profileId);
    },
    // Transactions that first arrived after `since`, oldest first.
    transactionsFirstSeenSince(since: string) {
      return db
        .prepare<
          unknown[],
          { id: string; payload: string; firstSeenAt: string }
        >(
          `SELECT id,payload,first_seen_at AS firstSeenAt FROM financial_transactions
           WHERE profile_id=? AND first_seen_at>? ORDER BY first_seen_at,id`,
        )
        .all(profileId, since)
        .map(row => ({
          value: open<FinancialTransaction>(row.payload, 'transaction', row.id),
          firstSeenAt: row.firstSeenAt,
        }));
    },
    insertObservation(
      source: Source,
      observation: Observation,
      id: string,
      digest: string,
    ) {
      db.prepare(
        'INSERT INTO financial_observations(profile_id,provider,connection_id,external_id,version,transaction_id,digest,payload) VALUES (?,?,?,?,?,?,?,?)',
      ).run(
        profileId,
        source.provider,
        source.connectionId,
        observation.externalId,
        observation.version,
        id,
        digest,
        vault.seal(
          observation,
          context(
            'observation',
            source.provider,
            source.connectionId,
            observation.externalId,
            observation.version,
          ),
        ),
      );
    },
    latestObservation(source: Source, externalId: string) {
      const row = db
        .prepare<
          unknown[],
          { transactionId: string; version: number; payload: string }
        >(
          'SELECT transaction_id AS transactionId,version,payload FROM financial_observations WHERE profile_id=? AND provider=? AND connection_id=? AND external_id=? ORDER BY version DESC LIMIT 1',
        )
        .get(profileId, source.provider, source.connectionId, externalId);
      return row
        ? {
            transactionId: row.transactionId,
            value: open<Observation>(
              row.payload,
              'observation',
              source.provider,
              source.connectionId,
              externalId,
              row.version,
            ),
          }
        : undefined;
    },
    history(source: Source, externalId: string): Observation[] {
      return db
        .prepare<unknown[], { version: number; payload: string }>(
          'SELECT version,payload FROM financial_observations WHERE profile_id=? AND provider=? AND connection_id=? AND external_id=? ORDER BY version',
        )
        .all(profileId, source.provider, source.connectionId, externalId)
        .map(row =>
          open<Observation>(
            row.payload,
            'observation',
            source.provider,
            source.connectionId,
            externalId,
            row.version,
          ),
        );
    },
    mapTransaction(fileId: string, id: string, actualId: string) {
      onUniqueConflict('financial-transaction-already-mapped', () =>
        db
          .prepare(
            `INSERT INTO financial_transaction_links(file_id,profile_id,transaction_id,actual_transaction_id) VALUES (?,?,?,?)
         ON CONFLICT(file_id,profile_id,transaction_id) DO UPDATE SET actual_transaction_id=excluded.actual_transaction_id`,
          )
          .run(fileId, profileId, id, actualId),
      );
    },
    // The canonical transaction a budget row is acknowledged for, if any.
    transactionForActual(fileId: string, actualId: string) {
      return db
        .prepare<unknown[], { transaction_id: string }>(
          'SELECT transaction_id FROM financial_transaction_links WHERE file_id=? AND profile_id=? AND actual_transaction_id=?',
        )
        .get(fileId, profileId, actualId)?.transaction_id;
    },
    acknowledgeRemoval(fileId: string, id: string) {
      db.prepare(
        `INSERT INTO financial_transaction_links(file_id,profile_id,transaction_id,removal_acknowledged) VALUES (?,?,?,1)
         ON CONFLICT(file_id,profile_id,transaction_id) DO UPDATE SET removal_acknowledged=1`,
      ).run(fileId, profileId, id);
    },
    // In every budget: a transaction the source brings back is live again,
    // and a later removal applies wherever it is mapped. In a budget where
    // its account is unmapped, the link was kept only for a removal (pending
    // or excluded) that no longer stands, so it goes: a removal recorded
    // there later happens while unmapped and must not apply.
    clearRemovalAcknowledgement(id: string) {
      db.prepare(
        `DELETE FROM financial_transaction_links AS l
         WHERE l.profile_id=? AND l.transaction_id=? AND NOT EXISTS (
           SELECT 1 FROM financial_transactions t
           JOIN financial_account_links a
             ON a.profile_id=t.profile_id AND a.account_id=t.account_id
           WHERE t.profile_id=l.profile_id AND t.id=l.transaction_id
             AND a.file_id=l.file_id
         )`,
      ).run(profileId, id);
      db.prepare(
        'UPDATE financial_transaction_links SET removal_acknowledged=0, removal_excluded=0 WHERE profile_id=? AND transaction_id=?',
      ).run(profileId, id);
    },
    // These removals were recorded while the account had no link in this
    // budget, so they never delete its rows there. A transaction that still
    // has a link here (a removal pending since before the unmap) keeps it
    // and still applies.
    excludeRemovals(fileId: string, ids: readonly string[]) {
      const exclude = db.prepare(
        `INSERT INTO financial_transaction_links(file_id,profile_id,transaction_id,removal_excluded) VALUES (?,?,?,1)
         ON CONFLICT(file_id,profile_id,transaction_id) DO NOTHING`,
      );
      for (const id of ids) exclude.run(fileId, profileId, id);
    },
    // Each mapped account's opening row in this budget, by account.
    openingRows(fileId: string) {
      return new Map(
        db
          .prepare<unknown[], { account_id: string; row_id: string }>(
            `SELECT account_id, opening_transaction_id AS row_id FROM financial_account_links
             WHERE file_id=? AND profile_id=? AND opening_transaction_id IS NOT NULL`,
          )
          .all(fileId, profileId)
          .map(row => [row.account_id, row.row_id] as const),
      );
    },
    // The account whose opening this budget row holds, if any.
    openingForActual(fileId: string, actualId: string) {
      return db
        .prepare<unknown[], { account_id: string }>(
          'SELECT account_id FROM financial_account_links WHERE file_id=? AND opening_transaction_id=?',
        )
        .get(fileId, actualId)?.account_id;
    },
    acknowledgeOpening(fileId: string, id: string, actualId: string) {
      onUniqueConflict('financial-transaction-already-mapped', () =>
        db
          .prepare(
            'UPDATE financial_account_links SET opening_transaction_id=? WHERE file_id=? AND profile_id=? AND account_id=?',
          )
          .run(actualId, fileId, profileId, id),
      );
    },
    // The balance a source reported at `version`. A newer version already
    // stored wins; the same version (a retry) writes the same value again.
    saveBalance(
      source: Source,
      accountId: string,
      version: number,
      balance: AccountBalance,
    ) {
      db.prepare(
        `INSERT INTO financial_account_balances(profile_id,account_id,provider,connection_id,version,as_of,payload) VALUES (?,?,?,?,?,?,?)
         ON CONFLICT(profile_id,account_id,provider,connection_id) DO UPDATE
           SET version=excluded.version, as_of=excluded.as_of, payload=excluded.payload
           WHERE excluded.version >= financial_account_balances.version`,
      ).run(
        profileId,
        accountId,
        source.provider,
        source.connectionId,
        version,
        balance.asOf,
        vault.seal(
          balance.current,
          context('balance', accountId, source.provider, source.connectionId),
        ),
      );
    },
    // The balance a source reported for `day`. A later read of the same day
    // replaces it; an older version never does.
    saveDailyBalance(
      source: Source,
      accountId: string,
      day: string,
      version: number,
      balance: AccountBalance,
    ) {
      db.prepare(
        `INSERT INTO financial_balance_history(profile_id,account_id,provider,connection_id,day,version,as_of,payload) VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(profile_id,account_id,provider,connection_id,day) DO UPDATE
           SET version=excluded.version, as_of=excluded.as_of, payload=excluded.payload
           WHERE excluded.version >= financial_balance_history.version`,
      ).run(
        profileId,
        accountId,
        source.provider,
        source.connectionId,
        day,
        version,
        balance.asOf,
        vault.seal(
          balance.current,
          context(
            'balance-history',
            accountId,
            source.provider,
            source.connectionId,
            day,
          ),
        ),
      );
    },
    // Every recorded day of every account, one row per source.
    dailyBalances(): DailyBalance[] {
      return db
        .prepare<
          unknown[],
          {
            account_id: string;
            provider: string;
            connection_id: string;
            day: string;
            as_of: string;
            payload: string;
          }
        >(
          `SELECT account_id,provider,connection_id,day,as_of,payload FROM financial_balance_history
           WHERE profile_id=? ORDER BY account_id,day,provider,connection_id`,
        )
        .all(profileId)
        .map(row => ({
          accountId: row.account_id,
          day: row.day,
          current: open<AccountBalance['current']>(
            row.payload,
            'balance-history',
            row.account_id,
            row.provider,
            row.connection_id,
            row.day,
          ),
          asOf: row.as_of,
        }));
    },
    // The source reports no balance for the account at `version`.
    forgetBalance(source: Source, accountId: string, version: number) {
      db.prepare(
        'DELETE FROM financial_account_balances WHERE profile_id=? AND account_id=? AND provider=? AND connection_id=? AND version <= ?',
      ).run(
        profileId,
        accountId,
        source.provider,
        source.connectionId,
        version,
      );
    },
    balances(): StoredAccountBalance[] {
      return db
        .prepare<
          unknown[],
          {
            account_id: string;
            provider: string;
            connection_id: string;
            version: number;
            as_of: string;
            payload: string;
          }
        >(
          `SELECT account_id,provider,connection_id,version,as_of,payload FROM financial_account_balances
           WHERE profile_id=? ORDER BY account_id,provider,connection_id`,
        )
        .all(profileId)
        .map(row => ({
          accountId: row.account_id,
          source: { provider: row.provider, connectionId: row.connection_id },
          version: row.version,
          current: open<AccountBalance['current']>(
            row.payload,
            'balance',
            row.account_id,
            row.provider,
            row.connection_id,
          ),
          asOf: row.as_of,
        }));
    },
  };
}
export type FinancialRepository = ReturnType<typeof createFinancialRepository>;
