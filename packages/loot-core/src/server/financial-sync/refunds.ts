import { v4 as uuidv4 } from 'uuid';

import * as db from '#server/db';
import { fromDateRepr } from '#server/models';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  LedgerPlanRefund,
  LedgerPlanTransferSide,
} from '#types/models';

// Refunds and repayments in the budget (docs/big-money/FINANCIAL_DATA.md,
// Refunds and repayments). The server matches an inflow to the purchase it
// pays back; here the inflow takes the purchase's category, so the purchase
// nets out where it was spent. No bank row is added or deleted and no amount
// changes; a full refund of a split purchase becomes a split mirroring it.
//
// The inflow follows the purchase's category for as long as it holds what
// was last applied. Once the user changes it by hand it is theirs: not
// followed, and not taken back by an undo.

export type RefundReport = NonNullable<
  LedgerAcknowledgement['refunds']
>[number];

export type RefundHeldReason =
  /**
   * Another device applied it; this copy has not received that yet. Held
   * for `APPLY_WAIT_MS` from its report, then applied here.
   */
  | 'applied-on-its-way'
  /** A row is not in the budget, or the user deleted it. */
  | 'row-missing'
  /** The inflow is reconciled; its category is the user's. */
  | 'reconciled'
  /** The inflow is split, or is one side of a transfer. */
  | 'split'
  | 'linked-elsewhere'
  /** The purchase, or a line of its split, has no category to follow. */
  | 'purchase-uncategorized'
  /** A partial refund of a split purchase: the user picks the category. */
  | 'split-partial'
  /** The inflow has a category, so an automatic match waits for review. */
  | 'categorized'
  /** The user changed the inflow's category after it was applied. */
  | 'categorized-by-you';

export type RefundResult = {
  /** Inflows given their purchase's category. */
  applied: number;
  /** Applied inflows brought to their purchase's new category. */
  followed: number;
  /** Inflows given back their own category. */
  unapplied: number;
  held: Array<{ matchId: string; reason: RefundHeldReason }>;
};

export const APPLY_WAIT_MS = 2 * 24 * 60 * 60 * 1000;

type Line = { category: string | null; amount: number };
// What a match gave the inflow: one category, or the lines of a split.
type Applied = { category: string } | { lines: Line[] };
// A synced preference per match, written with the change it records, like
// a transfer's link record: the revision applied, the inflow's category
// before, and what was applied, so an undo gives back the category and a
// hand edit is told apart from what the coordinator wrote.
type RefundRecord = {
  revision: number;
  before: string | null;
  applied: Applied;
};
const PREFIX = 'refund-link-';

async function readRecord(matchId: string): Promise<RefundRecord | null> {
  const pref = await db.first<{ value: string | null }>(
    'SELECT value FROM preferences WHERE id = ?',
    [PREFIX + matchId],
  );
  if (pref?.value == null) return null;
  try {
    const record = JSON.parse(pref.value) as Partial<RefundRecord> | null;
    return record &&
      Number.isSafeInteger(record.revision) &&
      typeof record.applied === 'object' &&
      record.applied !== null
      ? (record as RefundRecord)
      : null;
  } catch {
    return null;
  }
}
async function writeRecord(matchId: string, record: RefundRecord | null) {
  // Synced preferences cannot be deleted; a null value reads as none.
  await db.update('preferences', {
    id: PREFIX + matchId,
    value: record === null ? null : JSON.stringify(record),
  });
}

type BudgetRow = {
  id: string;
  account: string;
  imported_id: string | null;
  payee: string | null;
  category: string | null;
  transfer_id: string | null;
  date: number;
  amount: number;
  cleared: boolean;
  reconciled: boolean;
  tombstone: boolean;
  is_parent: boolean;
};
type RowQuery = Omit<
  BudgetRow,
  'cleared' | 'reconciled' | 'tombstone' | 'is_parent'
> & {
  cleared: 0 | 1 | null;
  reconciled: 0 | 1 | null;
  tombstone: 0 | 1 | null;
  is_parent: 0 | 1 | null;
};

// SQLite limits bound parameters per statement.
const CHUNK = 400;

async function readRows(sides: readonly LedgerPlanTransferSide[]) {
  const found = new Map<string, BudgetRow>();
  async function select(column: 'id' | 'imported_id', values: string[]) {
    for (let i = 0; i < values.length; i += CHUNK) {
      const chunk = values.slice(i, i + CHUNK);
      const rows = await db.all<RowQuery>(
        `SELECT id, account, imported_id, payee, category, transfer_id, date,
                amount, cleared, reconciled, tombstone, is_parent
           FROM v_transactions_internal
          WHERE is_child = 0 AND ${column} IN (${chunk.map(() => '?').join(',')})`,
        chunk,
      );
      for (const row of rows) {
        found.set(row.id, {
          ...row,
          cleared: row.cleared === 1,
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
// row with its import ID.
function rowOf(side: LedgerPlanTransferSide, rows: readonly BudgetRow[]) {
  const row =
    rows.find(r => r.id === side.actualTransactionId) ??
    rows.find(r => r.imported_id === side.importedId && !r.tombstone);
  return row && !row.tombstone ? row : null;
}
/** A split's live lines, in the order the budget shows them. */
async function linesOf(parentId: string): Promise<Line[]> {
  return db.all<Line>(
    `SELECT category, amount FROM v_transactions_internal
      WHERE parent_id = ? AND tombstone = 0
      ORDER BY sort_order DESC, id`,
    [parentId],
  );
}

/**
 * An inflow's share of each line of a split purchase, rounded the way
 * Actual's split Distribute rounds (`onDistributeRemainder`): each share is
 * floored to the cent, and the leftover cents go one at a time to the lines
 * in their order. A full refund gives back each line exactly. Pure.
 */
export function mirrorLines(purchase: readonly Line[], inflow: number) {
  const weights = purchase.map(l => BigInt(-l.amount));
  const total = weights.reduce((a, b) => a + b, 0n);
  const amount = BigInt(inflow);
  const shares = weights.map(w => (amount * w) / total);
  let left = amount - shares.reduce((a, b) => a + b, 0n);
  return purchase.map((line, i) => {
    const cent = left > 0n ? 1n : 0n;
    left -= cent;
    return { category: line.category, amount: Number(shares[i] + cent) };
  });
}

function sameLines(a: readonly Line[], b: readonly Line[]) {
  return (
    a.length === b.length &&
    a.every(
      (line, i) =>
        line.category === b[i].category && line.amount === b[i].amount,
    )
  );
}
function sameApplied(a: Applied, b: Applied) {
  return 'category' in a
    ? 'category' in b && a.category === b.category
    : 'lines' in b && sameLines(a.lines, b.lines);
}
// Whether the inflow still holds what was applied: the user has not
// changed it by hand.
async function holdsApplied(inflow: BudgetRow, applied: Applied) {
  return 'category' in applied
    ? !inflow.is_parent && inflow.category === applied.category
    : inflow.is_parent && sameLines(await linesOf(inflow.id), applied.lines);
}

// What the inflow should have, from the purchase as it is now.
async function targetOf(
  purchase: BudgetRow,
  inflow: BudgetRow,
): Promise<Applied | RefundHeldReason> {
  if (!purchase.is_parent) {
    return purchase.category
      ? { category: purchase.category }
      : 'purchase-uncategorized';
  }
  const lines = await linesOf(purchase.id);
  if (lines.length === 0 || lines.some(l => l.amount > 0)) {
    return 'split-partial';
  }
  if (lines.some(l => !l.category)) return 'purchase-uncategorized';
  if (inflow.amount !== -purchase.amount) return 'split-partial';
  return { lines: mirrorLines(lines, inflow.amount) };
}

async function removeLines(inflow: BudgetRow) {
  const children = await db.all<{ id: string }>(
    'SELECT id FROM v_transactions_internal WHERE parent_id = ? AND tombstone = 0',
    [inflow.id],
  );
  for (const child of children) await db.deleteTransaction(child);
}
async function write(inflow: BudgetRow, target: Applied) {
  if (inflow.is_parent) await removeLines(inflow);
  if ('category' in target) {
    await db.updateTransaction({
      id: inflow.id,
      is_parent: false,
      category: target.category,
    });
    return;
  }
  await db.updateTransaction({
    id: inflow.id,
    is_parent: true,
    category: null,
  });
  for (const [i, line] of target.lines.entries()) {
    await db.insertTransaction({
      id: uuidv4(),
      account: inflow.account,
      date: fromDateRepr(inflow.date),
      amount: line.amount,
      category: line.category,
      payee: inflow.payee,
      cleared: inflow.cleared,
      is_child: true,
      parent_id: inflow.id,
      // The budget shows lines by sort order, highest first.
      sort_order: target.lines.length - i,
    });
  }
}
async function restore(inflow: BudgetRow, before: string | null) {
  if (inflow.is_parent) await removeLines(inflow);
  await db.updateTransaction({
    id: inflow.id,
    is_parent: false,
    category: before,
  });
}

function waiting(entry: LedgerPlanRefund) {
  return (
    entry.appliedHere &&
    entry.appliedAt !== null &&
    Date.now() - Date.parse(entry.appliedAt) < APPLY_WAIT_MS
  );
}
function heldReason(
  entry: LedgerPlanRefund,
  purchase: BudgetRow | null,
  inflow: BudgetRow | null,
): RefundHeldReason | null {
  if (!purchase || !inflow) return 'row-missing';
  if (inflow.reconciled) return 'reconciled';
  if (inflow.transfer_id) return 'linked-elsewhere';
  if (inflow.is_parent) return 'split';
  if (entry.decidedBy === 'automatic' && inflow.category) return 'categorized';
  return null;
}

/**
 * After the bank rows are written: give each listed inflow its purchase's
 * category, keep applied ones following the purchase, and take back the
 * matches the server no longer stands by. Returns what to report.
 */
export async function applyRefunds(plan: LedgerPlan) {
  const refunds = plan.refunds ?? [];
  const undos = plan.refundUndos ?? [];
  const reports: RefundReport[] = [];
  const result: RefundResult = {
    applied: 0,
    followed: 0,
    unapplied: 0,
    held: [],
  };
  const rows = await readRows(
    [...refunds, ...undos].flatMap(e => [e.purchase, e.inflow]),
  );

  for (const undo of undos) {
    const record = await readRecord(undo.matchId);
    const report = {
      matchId: undo.matchId,
      revision: undo.revision,
      outcome: 'unapplied' as const,
    };
    if (record) {
      const inflow = rowOf(undo.inflow, rows);
      // A category the user set since is theirs to keep.
      if (inflow && (await holdsApplied(inflow, record.applied))) {
        await restore(inflow, record.before);
        result.unapplied++;
      }
      await writeRecord(undo.matchId, null);
      reports.push(report);
    } else if (undo.appliedHere) {
      // A device of this budget applied it, and this copy has not received
      // that: reporting it undone now would leave it applied when it
      // arrives. The server lists it until a device that has it undoes it.
      result.held.push({ matchId: undo.matchId, reason: 'applied-on-its-way' });
    } else {
      reports.push(report);
    }
  }

  for (const entry of refunds) {
    const purchase = rowOf(entry.purchase, rows);
    const inflow = rowOf(entry.inflow, rows);
    const report = {
      matchId: entry.matchId,
      revision: entry.revision,
      outcome: 'applied' as const,
    };
    const record = await readRecord(entry.matchId);
    if (record && purchase && inflow) {
      if (!(await holdsApplied(inflow, record.applied))) {
        result.held.push({
          matchId: entry.matchId,
          reason: 'categorized-by-you',
        });
        continue;
      }
      const target = inflow.reconciled
        ? 'reconciled'
        : await targetOf(purchase, inflow);
      let applied = record.applied;
      if (typeof target === 'object' && !sameApplied(target, applied)) {
        await write(inflow, target);
        applied = target;
        result.followed++;
      }
      if (record.revision !== entry.revision || applied !== record.applied) {
        await writeRecord(entry.matchId, {
          revision: entry.revision,
          before: record.before,
          applied,
        });
      }
      if (!entry.appliedHere || record.revision !== entry.revision) {
        reports.push(report);
      }
      continue;
    }
    const reason =
      waiting(entry) && !record
        ? 'applied-on-its-way'
        : heldReason(entry, purchase, inflow);
    if (reason || !purchase || !inflow) {
      result.held.push({
        matchId: entry.matchId,
        reason: reason ?? 'row-missing',
      });
      continue;
    }
    const target = await targetOf(purchase, inflow);
    if (typeof target === 'string') {
      result.held.push({ matchId: entry.matchId, reason: target });
      continue;
    }
    await write(inflow, target);
    await writeRecord(entry.matchId, {
      revision: entry.revision,
      before: inflow.category,
      applied: target,
    });
    result.applied++;
    reports.push(report);
  }
  return { reports, result };
}
