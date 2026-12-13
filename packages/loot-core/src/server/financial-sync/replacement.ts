import { getClock } from '@actual-app/crdt';

import * as db from '#server/db';
import { batchMessages } from '#server/sync';
import { addDays, subDays } from '#shared/months';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  PlannedTransaction,
} from '#types/models';

// W2.3 slice 4, M2b (plans/w2-3-replace.md): a bank account linked again
// replaces its old link in the budget account it fills. The old link's rows
// are taken over by the new one, by giving each the new link's import ID,
// so the next sync updates them instead of adding them again. The budget
// keeps a record of the import IDs it changed, so the replacement can be
// undone exactly until the new link first writes to the account.

const MATCH_WINDOW_DAYS = 7;
/**
 * Above this many taken-over rows a replacement keeps no undo: the preview
 * says so (`undo: 'none'`), and the record goes once the server replaced.
 * Mutable for tests.
 */
export const REPLACEMENT_LIMITS = { undoRows: 20_000 };

// The records live in this budget's own database on the device that made
// the replacement, never in the synced data: only that device settles or
// undoes it, and other devices see the rows change through the sync. A
// whole-file download carries the table to a device with another CRDT
// node, which reads none of it.
const TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS big_money_replacements
    (account TEXT PRIMARY KEY, node TEXT NOT NULL, record TEXT NOT NULL);
`;

function thisNode() {
  return getClock().timestamp.node();
}

/** One of the old link's rows in this budget, as the server knows it. */
export type ReplacedRow = { canonicalId: string; actualTransactionId: string };

/** An old row the new link takes over. */
export type ReplacementAdoption = {
  importedId: string;
  rowId: string;
  /** A reconciled or split row stays so (decision 2). */
  stays?: 'reconciled' | 'split';
};

export type SortedReplacement = {
  adopt: ReplacementAdoption[];
  /** New rows that several old rows fit, or only a transfer does. */
  choose: Array<{ importedId: string; rowIds: string[] }>;
  /**
   * Old rows from the first day the new link reports that it does not
   * report: kept in the budget, never deleted.
   */
  kept: string[];
};

/** A preview's replacement: the sorted old rows, and its opening row. */
export type ReplacementPreview = SortedReplacement & {
  /** The replaced financial account. */
  replaces: string;
  /** The old opening row the new link takes over, if both have one. */
  opening: string | null;
  /**
   * `start-date`: the old link has too many rows for the server to keep, so
   * an undo puts back its start date and these rows' import IDs, not its
   * links to them; its next sync finds them by import ID.
   */
  undo: 'exact' | 'start-date' | 'none';
};

/**
 * What the budget changed for a replacement, so it can be undone. Written
 * before the server is asked (`budget-written`), so a device that stops in
 * between can find out on its next start whether the server replaced, and
 * put the rows back if not; `server-confirmed` once it did.
 */
export type ReplacementRecord = {
  /** The replaced financial account, and the one that replaced it. */
  replaces: string;
  account: string;
  phase: 'budget-written' | 'server-confirmed';
  /** False above the row limit: the record goes once the server replaced. */
  keepsUndo: boolean;
  /** Each taken-over row and the import ID it had before, compactly. */
  rows: Array<[rowId: string, previous: string | null]>;
  /** The old opening row the new link took over, if any. */
  opening: string | null;
};

const IMPORTED_PREFIX = 'big-money:';

type OldRow = {
  id: string;
  account: string;
  date: number;
  amount: number;
  imported_id: string | null;
  tombstone: 0 | 1 | null;
  is_child: 0 | 1 | null;
  is_parent: 0 | 1 | null;
  reconciled: 0 | 1 | null;
  transfer_id: string | null;
};

async function readRows(ids: readonly string[]): Promise<OldRow[]> {
  if (ids.length === 0) return [];
  return db.all<OldRow>(
    `SELECT id, account, date, amount, imported_id, tombstone, is_child,
            is_parent, reconciled, transfer_id
       FROM v_transactions_internal
      WHERE id IN (${ids.map(() => '?').join(',')})`,
    [...ids],
  );
}

function fits(row: OldRow, transaction: PlannedTransaction) {
  const date = db.fromDateRepr(row.date);
  return (
    row.amount === transaction.amount &&
    date >= subDays(transaction.date, MATCH_WINDOW_DAYS) &&
    date <= addDays(transaction.date, MATCH_WINDOW_DAYS)
  );
}

/**
 * Sorts the old link's live rows in `account` against the new link's
 * planned rows. An old row that alone fits one new row (same amount, within
 * the match window) and fits no other is taken over, reconciled and split
 * rows included (decision 2); a transfer, or several fitting rows, is the
 * user's choice. Old rows the new link does not report are kept from its
 * first reported day; earlier ones are history and not listed.
 */
export async function sortReplacement(
  account: string,
  planned: readonly PlannedTransaction[],
  old: readonly ReplacedRow[],
): Promise<SortedReplacement> {
  const rows = (await readRows(old.map(r => r.actualTransactionId))).filter(
    row => row.account === account && !row.tombstone && !row.is_child,
  );
  const mine = planned.filter(t => t.account === account);
  const fitting = new Map(
    mine.map(t => [t, rows.filter(row => fits(row, t))] as const),
  );
  const claims = new Map<string, number>();
  for (const list of fitting.values()) {
    for (const row of list) claims.set(row.id, (claims.get(row.id) ?? 0) + 1);
  }
  const taken = new Set<string>();
  const adopt: ReplacementAdoption[] = [];
  const choose: SortedReplacement['choose'] = [];
  for (const [transaction, list] of fitting) {
    if (list.length === 0) continue;
    for (const row of list) taken.add(row.id);
    const [only] = list;
    if (list.length === 1 && claims.get(only.id) === 1 && !only.transfer_id) {
      adopt.push({
        importedId: transaction.imported_id,
        rowId: only.id,
        ...(only.reconciled
          ? { stays: 'reconciled' as const }
          : only.is_parent
            ? { stays: 'split' as const }
            : {}),
      });
    } else {
      choose.push({
        importedId: transaction.imported_id,
        rowIds: list.map(row => row.id).sort(),
      });
    }
  }
  const first = mine.map(t => t.date).sort()[0];
  const kept =
    first === undefined
      ? []
      : rows
          .filter(row => !taken.has(row.id))
          .filter(row => db.fromDateRepr(row.date) >= first)
          .sort((a, b) => a.date - b.date || a.id.localeCompare(b.id))
          .map(row => row.id);
  return { adopt, choose, kept };
}

export async function readReplacement(
  account: string,
): Promise<ReplacementRecord | null> {
  db.execQuery(TABLE_SQL);
  const [row] = db.runQuery<{ record: string }>(
    'SELECT record FROM big_money_replacements WHERE account = ? AND node = ?',
    [account, thisNode()],
    true,
  );
  return row ? (JSON.parse(row.record) as ReplacementRecord) : null;
}

async function saveReplacement(
  account: string,
  record: ReplacementRecord | null,
) {
  db.execQuery(TABLE_SQL);
  if (record === null) {
    db.runQuery('DELETE FROM big_money_replacements WHERE account = ?', [
      account,
    ]);
    return;
  }
  db.runQuery(
    'INSERT OR REPLACE INTO big_money_replacements (account, node, record) VALUES (?, ?, ?)',
    [account, thisNode(), JSON.stringify(record)],
  );
}

/**
 * Gives each taken-over row the new link's import ID and keeps the record
 * that undoes it. All or none: when any row no longer holds (gone, moved,
 * split up, or already carrying the new ID), nothing is written. Call inside
 * one mutation, under the sync lock.
 */
export async function writeReplacement(
  account: string,
  {
    replaces,
    account: replacement,
    adopt,
    opening,
  }: {
    replaces: string;
    account: string;
    adopt: readonly ReplacementAdoption[];
    opening: string | null;
  },
): Promise<{ data: ReplacementRecord } | { error: string }> {
  const rows = new Map(
    (await readRows(adopt.map(a => a.rowId))).map(row => [row.id, row]),
  );
  const seen = new Set<string>();
  for (const { importedId } of adopt) {
    // Only a Big Money import ID names the new link's transaction.
    if (
      !importedId.startsWith(IMPORTED_PREFIX) ||
      importedId.length === IMPORTED_PREFIX.length
    ) {
      return { error: 'invalid-financial-adoption' };
    }
  }
  for (const { importedId, rowId } of adopt) {
    const row = rows.get(rowId);
    const holder = await db.first<{ id: string }>(
      'SELECT id FROM v_transactions_internal WHERE imported_id = ? AND tombstone = 0',
      [importedId],
    );
    if (
      !row ||
      row.tombstone ||
      row.is_child ||
      row.account !== account ||
      row.imported_id === importedId ||
      holder ||
      seen.has(rowId) ||
      seen.has(importedId)
    ) {
      return { error: 'financial-adoption-changed' };
    }
    seen.add(rowId);
    seen.add(importedId);
  }
  const record: ReplacementRecord = {
    replaces,
    account: replacement,
    phase: 'budget-written',
    keepsUndo: keepsUndoFor(adopt.length),
    rows: adopt.map(({ rowId }) => [
      rowId,
      rows.get(rowId)?.imported_id ?? null,
    ]),
    opening,
  };
  await saveReplacement(account, record);
  for (const { rowId, importedId } of adopt) {
    await db.updateTransaction({ id: rowId, imported_id: importedId });
  }
  return { data: record };
}

/**
 * Puts back the import IDs a replacement changed, then forgets its record:
 * only once the rows' batch has applied, so a batch that fails leaves the
 * record to try again. Returns the record, or null when there is nothing
 * to undo. Call inside `runMutator`, never inside another batch, whose
 * writes would apply only after the record is gone.
 */
export async function undoReplacementRows(
  account: string,
): Promise<ReplacementRecord | null> {
  const record = await readReplacement(account);
  if (!record) return null;
  await batchMessages(async () => {
    for (const [rowId, previous] of record.rows) {
      await db.updateTransaction({ id: rowId, imported_id: previous });
    }
  });
  await saveReplacement(account, null);
  return record;
}

/**
 * Takes on the records this device wrote under the CRDT node it had before
 * a reset or a download gave it a new one: the table never syncs, and an
 * uploaded or imported file leaves it out, so another node's rows here are
 * this device's own. A half-done one is settled like any other; a
 * confirmed one goes, since the undo would be asked under a lost node.
 */
export async function adoptOrphanedReplacements() {
  db.execQuery(TABLE_SQL);
  const node = thisNode();
  const orphans = db.runQuery<{ account: string; record: string }>(
    'SELECT account, record FROM big_money_replacements WHERE node != ?',
    [node],
    true,
  );
  for (const { account, record } of orphans) {
    const { phase } = JSON.parse(record) as ReplacementRecord;
    if (phase === 'budget-written') {
      db.runQuery(
        'UPDATE big_money_replacements SET node = ? WHERE account = ?',
        [node, account],
      );
    } else {
      await saveReplacement(account, null);
    }
  }
}

/** The SQL that leaves the records out of a file that leaves the device. */
export const DROP_REPLACEMENTS_SQL =
  'DROP TABLE IF EXISTS big_money_replacements;';

/** Whether a replacement taking over `rows` rows keeps an undo. */
export function keepsUndoFor(rows: number) {
  return rows <= REPLACEMENT_LIMITS.undoRows;
}

/** Forgets a replacement's record, keeping its rows as they are. */
export async function forgetReplacement(account: string) {
  await saveReplacement(account, null);
}

/**
 * The server made the replacement: the record is kept for the undo, or
 * goes when the replacement keeps none. Returns what is kept.
 */
export async function confirmReplacement(
  account: string,
): Promise<ReplacementRecord | null> {
  const record = await readReplacement(account);
  if (!record) return null;
  const confirmed = record.keepsUndo
    ? { ...record, phase: 'server-confirmed' as const }
    : null;
  await saveReplacement(account, confirmed);
  return confirmed;
}

/** Every budget account with a replacement record, and the record. */
export async function listReplacements(): Promise<
  Array<{ account: string; record: ReplacementRecord }>
> {
  db.execQuery(TABLE_SQL);
  return db
    .runQuery<{ account: string; record: string }>(
      'SELECT account, record FROM big_money_replacements WHERE node = ? ORDER BY account',
      [thisNode()],
      true,
    )
    .map(({ account, record }) => ({
      account,
      record: JSON.parse(record) as ReplacementRecord,
    }));
}

/**
 * Forgets the undo of each confirmed replacement a sync wrote to, as the
 * server ends its own on the same acknowledgement: a new row or opening of
 * the new link in that budget account, or a removal applied there. The
 * rows the replacement took over, acknowledged again, do not count.
 */
export async function endReplacementsWrittenBy(
  acknowledgement: LedgerAcknowledgement,
  deletions: LedgerPlan['deletions'],
) {
  const records = (await listReplacements()).filter(
    ({ record }) => record.phase === 'server-confirmed',
  );
  if (records.length === 0) return;
  const written = await readRows(
    acknowledgement.transactions.map(t => t.actualTransactionId),
  );
  const removed = new Set(acknowledgement.removals);
  for (const { account, record } of records) {
    const taken = new Set(record.rows.map(([rowId]) => rowId));
    const ended =
      written.some(row => row.account === account && !taken.has(row.id)) ||
      (acknowledgement.openings ?? []).some(
        o =>
          o.financialAccountId === record.account &&
          o.actualTransactionId !== record.opening,
      ) ||
      deletions.some(d => d.account === account && removed.has(d.canonicalId));
    if (ended) await saveReplacement(account, null);
  }
}

/** Takes back a replacement the server refused: as an undo. */
export const revertReplacement = undoReplacementRows;
