import * as db from '#server/db';
import { payeeForBankName } from '#server/payees/bank-names';
import type {
  LedgerPlan,
  LedgerPlanTransfer,
  LedgerPlanTransferSide,
  LedgerPlanWalletRow,
} from '#types/models';

import { readLinkRecord, restoreBankRow, writeLinkRecord } from './link-record';
import type { HeldReason } from './models';
import { waiting } from './transfers';
import type { TransferHeldReason } from './transfers';

// The rows a linked funding match adds to a wallet (W2.2 slice 3;
// docs/big-money/FINANCIAL_DATA.md, Funding matches): the leg a card charge
// or bank debit links to, a card's fee, and for unstated funding the payment
// itself. The match owns them, never the source: each has a row ID taken
// from its match, so two devices that write it write the same row, and the
// server lists them exactly while the match is linked. They are written only
// when the link will be made, and a derived row the plan no longer names is
// deleted.

export type WalletRowHeld = {
  matchId: string;
  importedId: string;
  /**
   * `locked`: reconciled; `split`: the user split it; never changed.
   * `deleted-by-user`: deleted while this link stands; written again with
   * the next link. `duplicate-rows`: another row carries its import ID.
   */
  reason: Extract<
    HeldReason,
    'locked' | 'split' | 'deleted-by-user' | 'duplicate-rows'
  >;
};
export type WalletRowsResult = {
  added: number;
  updated: number;
  removed: number;
  /** Derived rows the sync would change but leaves as the user has them. */
  held: WalletRowHeld[];
};

const PREFIXES = [
  'big-money:funding:',
  'big-money:fee:',
  'big-money:payment:',
] as const;

function matchOf(importedId: string) {
  return importedId.slice(importedId.indexOf(':', 'big-money:'.length) + 1);
}
/** A derived row's ID: the same on every device that writes it. */
export function walletRowId(
  matchId: string,
  kind: LedgerPlanWalletRow['kind'],
) {
  return `wallet-${matchId}-${kind}`;
}

// What the sync itself did to a match's derived rows, kept as a synced
// preference so it reaches every device with the rows: the link revision at
// which it last wrote them and the rows it has deleted since (a row deleted
// while that link stands, and not by the sync, is the user's, and stays
// deleted until the next link, even if the match leaves the plan for a
// sync and returns under it),
// and the revision at which it took a still-linked match apart because the
// match left the plan. Synced preferences cannot be deleted, so the marker
// of a dissolved match stays, a few bytes.
const PREFIX = 'wallet-rows-';
type Marker = {
  writtenAt: number | null;
  vanishedAt: number | null;
  /** Row IDs the sync deleted since it last wrote them. */
  syncDeleted: string[];
};
function deletedByUser(row: Row, marker: Marker, revision: number) {
  return (
    row.tombstone &&
    marker.writtenAt === revision &&
    !marker.syncDeleted.includes(row.id)
  );
}

async function readMarker(matchId: string): Promise<Marker> {
  const pref = await db.first<{ value: string | null }>(
    'SELECT value FROM preferences WHERE id = ?',
    [PREFIX + matchId],
  );
  try {
    const value = JSON.parse(pref?.value ?? 'null') as Partial<Marker> | null;
    const revision = (v: unknown) => (typeof v === 'number' ? v : null);
    return {
      writtenAt: revision(value?.writtenAt),
      vanishedAt: revision(value?.vanishedAt),
      syncDeleted: Array.isArray(value?.syncDeleted)
        ? value.syncDeleted.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return { writtenAt: null, vanishedAt: null, syncDeleted: [] };
  }
}
async function writeMarker(matchId: string, marker: Marker) {
  await db.update('preferences', {
    id: PREFIX + matchId,
    value: JSON.stringify(marker),
  });
}

type Row = {
  id: string;
  account: string;
  imported_id: string;
  imported_payee: string | null;
  transfer_id: string | null;
  date: number;
  amount: number;
  reconciled: boolean;
  is_parent: boolean;
  tombstone: boolean;
};
type RowQuery = Omit<Row, 'reconciled' | 'is_parent' | 'tombstone'> & {
  reconciled: 0 | 1 | null;
  is_parent: 0 | 1 | null;
  tombstone: 0 | 1 | null;
};
const COLUMNS = `id, account, imported_id, imported_payee, transfer_id, date,
  amount, reconciled, is_parent, tombstone`;
function rowOf(r: RowQuery): Row {
  return {
    ...r,
    reconciled: r.reconciled === 1,
    is_parent: r.is_parent === 1,
    tombstone: r.tombstone === 1,
  };
}

async function readDerived(): Promise<Row[]> {
  const rows = await db.all<RowQuery>(
    `SELECT ${COLUMNS} FROM v_transactions_internal
      WHERE is_child = 0 AND (${PREFIXES.map(() => 'imported_id LIKE ?').join(' OR ')})`,
    PREFIXES.map(p => `${p}%`),
  );
  return rows.map(rowOf);
}

// The live row holding a transfer's bank side, as transfers.ts finds it.
async function readSide(side: LedgerPlanTransferSide): Promise<Row | null> {
  const rows = (
    await db.all<RowQuery>(
      `SELECT ${COLUMNS} FROM v_transactions_internal
        WHERE is_child = 0 AND (id = ? OR imported_id = ?)`,
      [side.actualTransactionId ?? '', side.importedId],
    )
  ).map(rowOf);
  return (
    rows.find(r => r.id === side.actualTransactionId && !r.tombstone) ??
    rows.find(r => !r.tombstone) ??
    null
  );
}

/**
 * Before any bank row is written, and after the transfers that no longer
 * stand are undone: delete each derived row the plan no longer names, and
 * record that the sync deleted it. A row still linked to a bank row (its
 * match left the plan with nothing to undo) gives that row back its own
 * payee and category, and the match's link record is cleared, so it is not
 * taken for one the user undid. A reconciled row is the user's: kept, and
 * reported.
 */
export async function removeWalletRows(plan: LedgerPlan) {
  const listed = new Set((plan.walletRows ?? []).map(w => w.importedId));
  const held: WalletRowHeld[] = [];
  let removed = 0;
  for (const row of await readDerived()) {
    if (row.tombstone || listed.has(row.imported_id)) continue;
    const matchId = matchOf(row.imported_id);
    if (row.reconciled) {
      held.push({ matchId, importedId: row.imported_id, reason: 'locked' });
      continue;
    }
    const marker = await readMarker(matchId);
    if (row.transfer_id) {
      const other = await db.first<RowQuery>(
        `SELECT ${COLUMNS} FROM v_transactions_internal WHERE id = ?`,
        [row.transfer_id],
      );
      if (other && other.tombstone !== 1 && other.transfer_id === row.id) {
        await restoreBankRow(other);
      }
      const record = await readLinkRecord(matchId);
      if (record) {
        await writeLinkRecord(matchId, null);
        marker.vanishedAt = record.revision;
      }
    }
    // Without Actual's transfer hooks: the bank row was handled above.
    await db.deleteTransaction({ id: row.id });
    marker.syncDeleted = [...new Set([...marker.syncDeleted, row.id])];
    await writeMarker(matchId, marker);
    removed++;
  }
  return { removed, held };
}

/**
 * Why a funding match's link would be held, decided before its wallet rows
 * are written, so rows are written only for a link that will be made. Null
 * when it will be made, or already stands.
 */
async function holdOf(
  transfer: LedgerPlanTransfer,
  rows: readonly LedgerPlanWalletRow[],
  derived: readonly Row[],
  openAccounts: ReadonlySet<string>,
  marker: Marker,
): Promise<TransferHeldReason | null> {
  const out = await readSide(transfer.out);
  const legId = walletRowId(transfer.matchId, 'funding');
  const leg = derived.find(r => r.id === legId) ?? null;
  // A standing link is reported as such, whatever else holds its rows.
  if (
    out &&
    leg &&
    !leg.tombstone &&
    out.transfer_id === leg.id &&
    leg.transfer_id === out.id
  ) {
    return null;
  }
  if (rows.some(w => !openAccounts.has(w.transaction.account))) {
    return 'account-unavailable';
  }
  // A row of these import IDs that no sync wrote (its own row ID).
  if (
    rows.some(w =>
      derived.some(
        r =>
          r.imported_id === w.importedId &&
          !r.tombstone &&
          r.id !== walletRowId(w.matchId, w.kind),
      ),
    )
  ) {
    return 'duplicate-rows';
  }
  const record = await readLinkRecord(transfer.matchId);
  if (
    record?.revision !== transfer.revision &&
    waiting(transfer) &&
    marker.vanishedAt !== transfer.revision
  ) {
    return 'link-on-its-way';
  }
  // The user deleted the leg while this link stood.
  if (leg && deletedByUser(leg, marker, transfer.revision)) {
    return 'row-missing';
  }
  // As transfers.ts would hold the link: the charge must be here, and it
  // and a leg written before must be free to link.
  if (!out) return 'row-missing';
  const sides = leg && !leg.tombstone ? [out, leg] : [out];
  if (sides.some(r => r.reconciled)) return 'reconciled';
  if (sides.some(r => r.is_parent)) return 'split';
  if (sides.some(r => r.transfer_id)) return 'linked-elsewhere';
  return null;
}

/**
 * After the bank rows are written, before transfers are linked: for each
 * linked funding match whose link will be made, add the listed rows the
 * budget lacks and bring the others to the plan's amount and date. A row
 * the user deleted stays deleted; a reconciled or split one is never
 * changed. Returns the matches it held, for `linkTransfers`.
 */
export async function writeWalletRows(
  plan: LedgerPlan,
  openAccounts: ReadonlySet<string>,
) {
  const derived = await readDerived();
  const transfers = new Map(
    (plan.transfers ?? []).filter(t => t.funding).map(t => [t.matchId, t]),
  );
  const byMatch = new Map<string, LedgerPlanWalletRow[]>();
  for (const w of plan.walletRows ?? []) {
    byMatch.set(w.matchId, [...(byMatch.get(w.matchId) ?? []), w]);
  }
  const holds = new Map<string, TransferHeldReason>();
  const resumed = new Set<string>();
  const held: WalletRowHeld[] = [];
  let added = 0;
  let updated = 0;
  for (const [matchId, rows] of byMatch) {
    const transfer = transfers.get(matchId);
    if (!transfer) continue;
    const marker = await readMarker(matchId);
    if (marker.vanishedAt === transfer.revision) resumed.add(matchId);
    const hold = await holdOf(transfer, rows, derived, openAccounts, marker);
    if (hold) {
      holds.set(matchId, hold);
      continue;
    }
    // A standing link in an account closed since: its rows stay as they are.
    if (rows.some(w => !openAccounts.has(w.transaction.account))) continue;
    for (const { kind, importedId, transaction } of rows) {
      const id = walletRowId(matchId, kind);
      const row = derived.find(r => r.id === id);
      if (
        derived.some(
          r => r.imported_id === importedId && !r.tombstone && r.id !== id,
        )
      ) {
        held.push({ matchId, importedId, reason: 'duplicate-rows' });
      }
      const fields = {
        id,
        account: transaction.account,
        amount: transaction.amount,
        date: transaction.date,
        imported_id: importedId,
        imported_payee: transaction.imported_payee,
        cleared: !transaction.pending,
      };
      if (!row) {
        await db.insertTransaction({
          ...fields,
          payee: await payeeForBankName(transaction.imported_payee),
        });
        added++;
        continue;
      }
      if (row.tombstone) {
        // Deleted by the user while this link stands: it stays deleted.
        if (deletedByUser(row, marker, transfer.revision)) {
          held.push({ matchId, importedId, reason: 'deleted-by-user' });
          continue;
        }
        // Deleted by the sync, or under an earlier link: the same row again.
        await db.updateTransaction({
          ...fields,
          payee: await payeeForBankName(transaction.imported_payee),
          transfer_id: null,
          category: null,
          notes: null,
          reconciled: false,
          // A split's lines stay deleted: the row comes back whole.
          is_parent: false,
          tombstone: false,
        });
        added++;
        continue;
      }
      const date = db.toDateRepr(transaction.date);
      if (row.amount === transaction.amount && row.date === date) continue;
      if (row.reconciled || row.is_parent) {
        held.push({
          matchId,
          importedId,
          reason: row.reconciled ? 'locked' : 'split',
        });
        continue;
      }
      // Directly, like a bank row linked as a transfer: the transfer hooks
      // would copy the amount onto the charge, which follows its own bank.
      await db.updateTransaction({
        id: row.id,
        amount: transaction.amount,
        date: transaction.date,
      });
      updated++;
    }
    // Every listed row is now written (or the user's to keep deleted).
    if (
      marker.writtenAt !== transfer.revision ||
      marker.syncDeleted.length > 0
    ) {
      await writeMarker(matchId, {
        ...marker,
        writtenAt: transfer.revision,
        syncDeleted: [],
      });
    }
  }
  return { added, updated, held, holds, resumed };
}
