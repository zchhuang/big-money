import { createPayee } from '#server/accounts/payees';
import * as db from '#server/db';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  LedgerPlanTransfer,
  LedgerPlanTransferSide,
  LedgerPlanUnlink,
} from '#types/models';

// Transfers between the user's own accounts in the budget
// (docs/big-money/FINANCIAL_DATA.md, Transfers). The server matches the two
// bank transactions; here the two rows are linked the way "Make transfer"
// does, unlinked again when the match no longer stands, and a link the user
// undid is reported so the server never makes it again.
//
// The coordinator never unlinks rows it did not link: a transfer the user
// made by hand stays as the user made it.
//
// Writes go straight to the rows, as Actual's own transfer code does, never
// through its transfer hooks: those delete the other row when a transfer is
// undone, which is right for a row Actual created but would delete a bank
// row here.

export type TransferReport = NonNullable<
  LedgerAcknowledgement['transfers']
>[number];

export type TransferHeldReason =
  /** Another device linked them; this copy has not received it yet. */
  | 'link-on-its-way'
  /** A row is not in the budget, or the user deleted it. */
  | 'row-missing'
  /** A row is reconciled; its payee and category are the user's. */
  | 'reconciled'
  /** A row is split. */
  | 'split'
  /** A row is a transfer with another row already. */
  | 'linked-elsewhere'
  /** A row has a category, so an automatic link waits for review (D3). */
  | 'categorized';

export type TransferResult = {
  linked: number;
  unlinked: number;
  /** Links the user undid in the budget, now reported to the server. */
  undoneByUser: number;
  held: Array<{ matchId: string; reason: TransferHeldReason }>;
};

type TransferRow = {
  id: string;
  account: string;
  imported_id: string | null;
  imported_payee: string | null;
  transfer_id: string | null;
  category: string | null;
  reconciled: boolean;
  tombstone: boolean;
  is_parent: boolean;
};
type RowQuery = Omit<TransferRow, 'reconciled' | 'tombstone' | 'is_parent'> & {
  reconciled: 0 | 1 | null;
  tombstone: 0 | 1 | null;
  is_parent: 0 | 1 | null;
};
type Pair = { out: TransferRow | null; in: TransferRow | null };

// SQLite limits bound parameters per statement.
const CHUNK = 400;

async function readRows(sides: readonly LedgerPlanTransferSide[]) {
  const found = new Map<string, TransferRow>();
  async function select(column: 'id' | 'imported_id', values: string[]) {
    for (let i = 0; i < values.length; i += CHUNK) {
      const chunk = values.slice(i, i + CHUNK);
      const rows = await db.all<RowQuery>(
        `SELECT id, account, imported_id, imported_payee, transfer_id, category,
                reconciled, tombstone, is_parent
           FROM v_transactions_internal
          WHERE is_child = 0 AND ${column} IN (${chunk.map(() => '?').join(',')})`,
        chunk,
      );
      for (const row of rows) {
        found.set(row.id, {
          ...row,
          reconciled: row.reconciled === 1,
          tombstone: row.tombstone === 1,
          is_parent: row.is_parent === 1,
        });
      }
    }
  }
  await select(
    'id',
    sides.flatMap(s => (s.actualTransactionId ? [s.actualTransactionId] : [])),
  );
  await select(
    'imported_id',
    sides.map(s => s.importedId),
  );
  return [...found.values()];
}

// The row holding one side: the one the server was told about, else a live
// row with its import ID, else a deleted one.
function rowOf(side: LedgerPlanTransferSide, rows: readonly TransferRow[]) {
  return (
    rows.find(r => r.id === side.actualTransactionId) ??
    rows.find(r => r.imported_id === side.importedId && !r.tombstone) ??
    rows.find(r => r.imported_id === side.importedId) ??
    null
  );
}
function pairOf(
  entry: LedgerPlanTransfer | LedgerPlanUnlink,
  rows: readonly TransferRow[],
): Pair {
  return { out: rowOf(entry.out, rows), in: rowOf(entry.in, rows) };
}
function areLinked({ out, in: inflow }: Pair) {
  return (
    !!out &&
    !!inflow &&
    !out.tombstone &&
    !inflow.tombstone &&
    out.transfer_id === inflow.id &&
    inflow.transfer_id === out.id
  );
}

// Which revision of a match this budget linked, kept in the budget as a
// synced preference written in the same change as the link. It reaches
// another device together with the link, survives a sync reset and a backup,
// and tells a link of this revision from an older one. Rows this budget never
// linked (a transfer the user made by hand) have none, and are left alone.
const LINK_PREFIX = 'transfer-link-';
async function linkedRevision(matchId: string): Promise<number | null> {
  const pref = await db.first<{ value: string | null }>(
    'SELECT value FROM preferences WHERE id = ?',
    [LINK_PREFIX + matchId],
  );
  const revision = Number(pref?.value);
  return pref?.value != null && Number.isSafeInteger(revision)
    ? revision
    : null;
}
async function recordLink(matchId: string, revision: number | null) {
  // CRDT rows cannot be deleted; a null value reads as never linked.
  await db.update('preferences', {
    id: LINK_PREFIX + matchId,
    value: revision === null ? null : String(revision),
  });
}

async function descriptionPayee(row: TransferRow) {
  return row.imported_payee ? createPayee(row.imported_payee) : null;
}

// Puts both rows back as plain bank rows: no transfer, the bank's
// description as payee, no category.
async function cut(rows: TransferRow[]) {
  for (const row of rows) {
    await db.updateTransaction({
      id: row.id,
      transfer_id: null,
      payee: await descriptionPayee(row),
      category: null,
    });
  }
}

async function link(out: TransferRow, inflow: TransferRow) {
  async function transferPayee(account: string) {
    return (
      await db.first<{ id: string }>(
        'SELECT id FROM payees WHERE transfer_acct = ? AND tombstone = 0',
        [account],
      )
    )?.id;
  }
  const budgetTypes = await db.all<{ id: string; offbudget: 0 | 1 }>(
    'SELECT id, offbudget FROM accounts WHERE id IN (?, ?)',
    [out.account, inflow.account],
  );
  const offBudget = new Map(budgetTypes.map(a => [a.id, a.offbudget]));
  // As "Make transfer" does: a transfer within the budget, or outside it,
  // has no category; one that crosses its edge keeps its own.
  const clearCategory =
    offBudget.get(out.account) === offBudget.get(inflow.account);
  for (const [row, other] of [
    [out, inflow],
    [inflow, out],
  ]) {
    await db.updateTransaction({
      id: row.id,
      payee: await transferPayee(other.account),
      transfer_id: other.id,
      ...(clearCategory ? { category: null } : {}),
    });
  }
}

function sides(plan: LedgerPlan) {
  return [...(plan.transfers ?? []), ...(plan.unlinks ?? [])].flatMap(e => [
    e.out,
    e.in,
  ]);
}

/**
 * Undoes what this budget linked for a match: each live row still pointing at
 * the other loses the link, and a bank row Actual deleted when the user
 * changed the other row's payee comes back, if the bank still has it. Only
 * the rows that point at each other are touched; a row the user has since
 * put in another transfer keeps it.
 */
async function undo(pair: Pair, planned: ReadonlySet<string>) {
  const { out, in: inflow } = pair;
  if (!out || !inflow) return;
  const deleted = [out, inflow].filter(r => r.tombstone);
  // Deleting a linked row deletes both, so one deleted row of two is
  // Actual's doing, not the user's.
  if (deleted.length === 1 && planned.has(deleted[0].imported_id ?? '')) {
    const [row] = deleted;
    await db.updateTransaction({
      id: row.id,
      tombstone: false,
      transfer_id: null,
      payee: await descriptionPayee(row),
      category: null,
    });
  }
  for (const [row, other] of [
    [out, inflow],
    [inflow, out],
  ]) {
    if (!row.tombstone && row.transfer_id === other.id) {
      await cut([row]);
    }
  }
}

/**
 * Before the bank rows are written: undo links that no longer stand, and
 * notice links the user undid. Run first, so a row about to be deleted is no
 * longer linked (deleting a linked row deletes the other) and a bank row
 * that Actual deleted when the user undid the link is back for the sync.
 * Returns the matches it settled, which `linkTransfers` leaves alone.
 */
export async function undoTransfers(plan: LedgerPlan) {
  const reports: TransferReport[] = [];
  const held: TransferResult['held'] = [];
  const settled = new Set<string>();
  let unlinked = 0;
  let undoneByUser = 0;
  const rows = await readRows(sides(plan));
  const planned = new Set(plan.upserts.map(u => u.transaction.imported_id));

  for (const unlink of plan.unlinks ?? []) {
    const report = {
      matchId: unlink.matchId,
      revision: unlink.revision,
      outcome: 'unlinked' as const,
    };
    if ((await linkedRevision(unlink.matchId)) !== null) {
      const pair = pairOf(unlink, rows);
      const wasLinked =
        pair.out?.transfer_id === pair.in?.id ||
        pair.in?.transfer_id === pair.out?.id;
      await undo(pair, planned);
      await recordLink(unlink.matchId, null);
      if (wasLinked) unlinked++;
      reports.push(report);
    } else if (unlink.linkedHere) {
      // A device of this budget linked it, and this copy has not received
      // the link: undoing nothing now would leave it linked when it arrives.
      held.push({ matchId: unlink.matchId, reason: 'link-on-its-way' });
    } else {
      // Nothing of this budget's is linked: a link the user made by hand
      // between these rows is theirs to keep.
      reports.push(report);
    }
  }

  for (const transfer of plan.transfers ?? []) {
    if ((await linkedRevision(transfer.matchId)) !== transfer.revision) {
      continue;
    }
    const pair = pairOf(transfer, rows);
    const { out, in: inflow } = pair;
    if (areLinked(pair) || !out || !inflow) continue;
    // Both deleted: the user deleted the transfer, and the sync holds the
    // rows as deleted by the user.
    if (out.tombstone && inflow.tombstone) continue;
    // The user undid the link this budget made.
    await undo(pair, planned);
    await recordLink(transfer.matchId, null);
    undoneByUser++;
    settled.add(transfer.matchId);
    reports.push({
      matchId: transfer.matchId,
      revision: transfer.revision,
      outcome: 'unlinked-by-user',
    });
  }
  return { reports, held, settled, unlinked, undoneByUser };
}

/**
 * After the bank rows are written: link each listed transfer whose two rows
 * are here and free, and report the links that stand.
 */
export async function linkTransfers(
  plan: LedgerPlan,
  settled: ReadonlySet<string>,
) {
  const reports: TransferReport[] = [];
  const held: TransferResult['held'] = [];
  let linked = 0;
  const rows = await readRows(sides(plan));

  for (const transfer of plan.transfers ?? []) {
    if (settled.has(transfer.matchId)) continue;
    const pair = pairOf(transfer, rows);
    const report = {
      matchId: transfer.matchId,
      revision: transfer.revision,
      outcome: 'linked' as const,
    };
    const recorded = await linkedRevision(transfer.matchId);
    if (areLinked(pair)) {
      if (recorded !== transfer.revision) {
        await recordLink(transfer.matchId, transfer.revision);
      }
      if (!transfer.linkedHere) reports.push(report);
      continue;
    }
    const reason =
      transfer.linkedHere && recorded !== transfer.revision
        ? 'link-on-its-way'
        : heldReason(transfer, pair);
    if (reason) {
      held.push({ matchId: transfer.matchId, reason });
      continue;
    }
    await link(pair.out as TransferRow, pair.in as TransferRow);
    await recordLink(transfer.matchId, transfer.revision);
    linked++;
    reports.push(report);
  }
  return { reports, held, linked };
}

function heldReason(
  transfer: LedgerPlanTransfer,
  pair: Pair,
): TransferHeldReason | null {
  const rows = [pair.out, pair.in];
  if (rows.some(r => !r || r.tombstone)) return 'row-missing';
  const [out, inflow] = rows as TransferRow[];
  if (out.reconciled || inflow.reconciled) return 'reconciled';
  if (out.is_parent || inflow.is_parent) return 'split';
  if (out.transfer_id || inflow.transfer_id) return 'linked-elsewhere';
  if (transfer.decidedBy === 'automatic' && (out.category || inflow.category)) {
    return 'categorized';
  }
  return null;
}

/**
 * The rows of these that are linked as a transfer with a bank row. Their
 * bank updates skip Actual's transfer hooks, which would copy the change onto
 * the other bank row (its amount, payee and notes); the other row follows its
 * own bank transaction.
 */
export async function linkedToBankRows(ids: readonly string[]) {
  const found = new Set<string>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const rows = await db.all<{ id: string }>(
      `SELECT t.id
         FROM v_transactions_internal t
         JOIN v_transactions_internal p ON p.id = t.transfer_id
        WHERE t.id IN (${chunk.map(() => '?').join(',')})
          AND p.imported_id LIKE 'big-money:%'`,
      chunk,
    );
    for (const { id } of rows) found.add(id);
  }
  return found;
}

/**
 * Before deleting bank rows: a row linked as a transfer with another bank row
 * is unlinked first, so Actual does not delete the other with it.
 */
export async function detachBeforeDelete(ids: readonly string[]) {
  if (ids.length === 0) return;
  const deleting = new Set(ids);
  const partners: TransferRow[] = [];
  const leaving: string[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const rows = await db.all<RowQuery & { deleting_id: string }>(
      `SELECT p.id, p.account, p.imported_id, p.imported_payee, p.transfer_id,
              p.category, p.reconciled, p.tombstone, p.is_parent,
              t.id AS deleting_id
         FROM v_transactions_internal t
         JOIN v_transactions_internal p ON p.id = t.transfer_id
        WHERE t.id IN (${chunk.map(() => '?').join(',')})
          AND p.tombstone = 0 AND p.imported_id LIKE 'big-money:%'`,
      chunk,
    );
    for (const { deleting_id, ...row } of rows) {
      if (deleting.has(row.id)) continue;
      // Actual reads the link from the row it deletes, so that side is cut
      // too.
      leaving.push(deleting_id);
      partners.push({
        ...row,
        reconciled: row.reconciled === 1,
        tombstone: false,
        is_parent: row.is_parent === 1,
      });
    }
  }
  for (const id of leaving) {
    await db.updateTransaction({ id, transfer_id: null });
  }
  if (partners.length > 0) await cut(partners);
}
