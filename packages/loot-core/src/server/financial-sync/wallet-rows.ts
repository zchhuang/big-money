import { createPayee } from '#server/accounts/payees';
import * as db from '#server/db';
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
// itself. The match owns them, never the source: each is found by its own
// import ID, and the server lists them exactly while the match is linked.
// They are written only when the link will be made, and a derived row the
// plan no longer names is deleted.

export type WalletRowHeld = {
  matchId: string;
  importedId: string;
  /** `locked`: reconciled; `split`: the user split it. Never changed. */
  reason: Extract<HeldReason, 'locked' | 'split'>;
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

// What the sync itself did to a match's derived rows, kept as a synced
// preference so it reaches every device with the deletions: the rows it
// deleted (a deleted row it did not delete is the user's, and stays
// deleted), and the revision at which it took a still-linked match apart
// because the match left the plan.
const PREFIX = 'wallet-rows-';
type Marker = { removed: string[]; vanishedAt: number | null };

async function readMarker(matchId: string): Promise<Marker> {
  const pref = await db.first<{ value: string | null }>(
    'SELECT value FROM preferences WHERE id = ?',
    [PREFIX + matchId],
  );
  try {
    const value = JSON.parse(pref?.value ?? 'null') as Partial<Marker> | null;
    return {
      removed: Array.isArray(value?.removed) ? value.removed : [],
      vanishedAt:
        typeof value?.vanishedAt === 'number' ? value.vanishedAt : null,
    };
  } catch {
    return { removed: [], vanishedAt: null };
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
    marker.removed = [...new Set([...marker.removed, row.id])];
    await writeMarker(matchId, marker);
    removed++;
  }
  return { removed, held };
}

/**
 * Why a funding match's link would be held, decided before its wallet rows
 * are written, so rows are written only for a link that will be made.
 * Null when it will be made (or is already in place).
 */
async function holdOf(
  transfer: LedgerPlanTransfer,
  rows: readonly LedgerPlanWalletRow[],
  derived: readonly Row[],
  openAccounts: ReadonlySet<string>,
  marker: Marker,
): Promise<TransferHeldReason | null> {
  if (rows.some(w => !openAccounts.has(w.transaction.account))) {
    return 'account-unavailable';
  }
  if (
    rows.some(
      w =>
        derived.filter(r => r.imported_id === w.importedId && !r.tombstone)
          .length > 1,
    )
  ) {
    return 'duplicate-rows';
  }
  const out = await readSide(transfer.out);
  const leg =
    derived.find(
      r => r.imported_id === transfer.in.importedId && !r.tombstone,
    ) ?? null;
  if (out && leg && out.transfer_id === leg.id && leg.transfer_id === out.id) {
    return null;
  }
  const record = await readLinkRecord(transfer.matchId);
  if (
    record?.revision !== transfer.revision &&
    waiting(transfer) &&
    marker.vanishedAt !== transfer.revision
  ) {
    return 'link-on-its-way';
  }
  // As transfers.ts would hold the link, for the rows that exist.
  for (const row of [out, leg]) {
    if (row === leg && !row) continue;
    if (!row) return 'row-missing';
    if (row.reconciled) return 'reconciled';
    if (row.is_parent) return 'split';
    if (row.transfer_id) return 'linked-elsewhere';
  }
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
    for (const { importedId, transaction } of rows) {
      const mine = derived.filter(r => r.imported_id === importedId);
      const row = mine.find(r => !r.tombstone);
      if (!row) {
        // Deleted by the user: it stays deleted.
        if (mine.some(r => !marker.removed.includes(r.id))) continue;
        await db.insertTransaction({
          account: transaction.account,
          amount: transaction.amount,
          date: transaction.date,
          imported_id: importedId,
          imported_payee: transaction.imported_payee,
          payee: await createPayee(transaction.imported_payee),
          cleared: !transaction.pending,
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
  }
  return { added, updated, held, holds, resumed };
}
