import * as db from '#server/db';
import { fromDateRepr, toDateRepr } from '#server/models';
import { subDays } from '#shared/months';
import { PICK_WINDOW_DAYS } from '#shared/refunds';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  LedgerPlanRefund,
  LedgerPlanTransferSide,
  RefundReviewEntry,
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
  /** The inflow is in an off-budget account: nothing nets out there. */
  | 'off-budget'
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
  offbudget: boolean;
};
type RowQuery = Omit<
  BudgetRow,
  'cleared' | 'reconciled' | 'tombstone' | 'is_parent' | 'offbudget'
> & {
  offbudget: 0 | 1 | null;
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
        `SELECT t.id, t.account, t.imported_id, t.payee, t.category,
                t.transfer_id, t.date, t.amount, t.cleared, t.reconciled,
                t.tombstone, t.is_parent, a.offbudget
           FROM v_transactions_internal t
           LEFT JOIN accounts a ON a.id = t.account
          WHERE t.is_child = 0 AND t.${column} IN (${chunk.map(() => '?').join(',')})`,
        chunk,
      );
      for (const row of rows) {
        found.set(row.id, {
          ...row,
          cleared: row.cleared === 1,
          reconciled: row.reconciled === 1,
          tombstone: row.tombstone === 1,
          is_parent: row.is_parent === 1,
          offbudget: row.offbudget === 1,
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

/**
 * A mirrored line's id: the match and the line's place. Two devices
 * applying a split write the same rows, whichever version of the purchase
 * each saw, and the sync merges them field by field instead of adding a
 * second split. Lines past the end of the current mirror are removed.
 */
function lineId(matchId: string, index: number) {
  return `refund-${matchId}-${index}`;
}
const LINE_ID = /^refund-(.+)-(\d+)$/;

async function removeLines(inflow: BudgetRow) {
  const children = await db.all<{ id: string }>(
    'SELECT id FROM v_transactions_internal WHERE parent_id = ? AND tombstone = 0',
    [inflow.id],
  );
  for (const child of children) await db.deleteTransaction(child);
}
async function write(matchId: string, inflow: BudgetRow, target: Applied) {
  if ('category' in target) {
    if (inflow.is_parent) await removeLines(inflow);
    await db.updateTransaction({
      id: inflow.id,
      is_parent: false,
      category: target.category,
    });
    return;
  }
  // Lines that are not this mirror's (or past its end) go; the mirror's
  // own are written over in place.
  const keep = new Set(target.lines.map((_, i) => lineId(matchId, i)));
  const children = await db.all<{ id: string }>(
    'SELECT id FROM v_transactions_internal WHERE parent_id = ? AND tombstone = 0',
    [inflow.id],
  );
  for (const child of children) {
    if (!keep.has(child.id)) await db.deleteTransaction(child);
  }
  await db.updateTransaction({
    id: inflow.id,
    is_parent: true,
    category: null,
  });
  for (const [i, line] of target.lines.entries()) {
    const fields = {
      id: lineId(matchId, i),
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
    };
    // A line written before is the same row. A live one keeps the user's
    // notes; one taken away since comes back as the mirror wrote it.
    const existing = await db.first<{ tombstone: 0 | 1 }>(
      'SELECT tombstone FROM transactions WHERE id = ?',
      [fields.id],
    );
    if (existing?.tombstone === 1) {
      await db.updateTransaction({
        ...fields,
        notes: null,
        reconciled: false,
        tombstone: false,
      });
    } else if (existing) {
      await db.updateTransaction(fields);
    } else {
      await db.insertTransaction(fields);
    }
  }
}
/**
 * Removes this match's lines past the end of what its record says it
 * applied: left by another device that mirrored a longer version of the
 * purchase, whose record lost to this one in the sync.
 */
async function pruneLines(
  matchId: string,
  inflow: BudgetRow,
  applied: Applied,
) {
  const count = 'lines' in applied ? applied.lines.length : 0;
  const children = await db.all<{ id: string }>(
    'SELECT id FROM v_transactions_internal WHERE parent_id = ? AND tombstone = 0',
    [inflow.id],
  );
  for (const child of children) {
    const m = LINE_ID.exec(child.id);
    if (m && m[1] === matchId && Number(m[2]) >= count) {
      await db.deleteTransaction(child);
    }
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
  entry: Pick<RefundReviewEntry, 'decidedBy'>,
  purchase: BudgetRow | null,
  inflow: BudgetRow | null,
): RefundHeldReason | null {
  if (!purchase || !inflow) return 'row-missing';
  if (inflow.reconciled) return 'reconciled';
  if (inflow.offbudget) return 'off-budget';
  if (inflow.transfer_id) return 'linked-elsewhere';
  if (inflow.is_parent) return 'split';
  if (entry.decidedBy === 'automatic' && inflow.category) return 'categorized';
  return null;
}

/** One step of taking matches back before the bank rows are written. */
type UndoStep =
  /** Leave the match applied, and report why. */
  | { kind: 'held'; matchId: string; reason: RefundHeldReason }
  /** Give the inflow back what it had, forget the match, and report it. */
  | {
      kind: 'restore';
      matchId: string;
      inflow: BudgetRow;
      before: string | null;
      report: RefundReport;
    }
  /** Forget the match without touching the inflow, and report it. */
  | { kind: 'forget'; matchId: string; report: RefundReport }
  /** Only report it. */
  | { kind: 'report'; report: RefundReport };

/**
 * What `undoRefunds` will do, read from the budget and written nowhere:
 * the matches the server no longer stands by, and the mirrored splits whose
 * inflow the bank has changed. The held list reads it too, so a split the
 * sync takes back before it writes is not shown as held.
 */
export async function decideRefundUndos(
  plan: LedgerPlan,
  amountLands: ReadonlyMap<string, string>,
): Promise<UndoStep[]> {
  const refunds = plan.refunds ?? [];
  const undos = plan.refundUndos ?? [];
  const steps: UndoStep[] = [];
  const before = await readRows(
    [...refunds, ...undos].flatMap(e => [e.purchase, e.inflow]),
  );
  // Inflows an earlier step restores. Done in place, as the sync once did,
  // a restore removes the inflow's lines before the next record is read:
  // a later record of lines on it no longer holds (it is forgotten, or
  // left), so one inflow is restored once. A record of a category is read
  // against the row as it was, as before.
  const restored = new Set<string>();
  async function holds(inflow: BudgetRow, applied: Applied) {
    if (restored.has(inflow.id) && 'lines' in applied) return false;
    return holdsApplied(inflow, applied);
  }

  for (const undo of undos) {
    const record = await readRecord(undo.matchId);
    const report = {
      matchId: undo.matchId,
      revision: undo.revision,
      outcome: 'unapplied' as const,
    };
    if (record) {
      const inflow = rowOf(undo.inflow, before);
      // A category the user set since is theirs to keep.
      const ours = !!inflow && (await holds(inflow, record.applied));
      if (inflow && ours && inflow.reconciled) {
        // The user settled the row as it is, as for applying: held, and
        // listed again until they unreconcile it or change it themselves.
        steps.push({
          kind: 'held',
          matchId: undo.matchId,
          reason: 'reconciled',
        });
      } else if (inflow && ours) {
        restored.add(inflow.id);
        steps.push({
          kind: 'restore',
          matchId: undo.matchId,
          inflow,
          before: record.before,
          report,
        });
      } else {
        steps.push({ kind: 'forget', matchId: undo.matchId, report });
      }
    } else if (undo.appliedHere) {
      // A device of this budget applied it, and this copy has not received
      // that: reporting it undone now would leave it applied when it
      // arrives. The server lists it until a device that has it undoes it.
      steps.push({
        kind: 'held',
        matchId: undo.matchId,
        reason: 'applied-on-its-way',
      });
    } else {
      steps.push({ kind: 'report', report });
    }
  }

  for (const entry of refunds) {
    const record = await readRecord(entry.matchId);
    const inflow = rowOf(entry.inflow, before);
    if (
      !record ||
      !inflow ||
      !('lines' in record.applied) ||
      // Only when the bank's amount will land on this row: an amount the
      // sync holds anyway (a closed account, a reconciled row, a row it
      // cannot tie to the bank's) would take the mirror away every sync.
      amountLands.get(entry.inflow.canonicalId) !== inflow.id ||
      !(await holds(inflow, record.applied))
    ) {
      continue;
    }
    restored.add(inflow.id);
    steps.push({
      kind: 'restore',
      matchId: entry.matchId,
      inflow,
      before: record.before,
      report: {
        matchId: entry.matchId,
        revision: entry.revision,
        outcome: 'unapplied',
      },
    });
  }
  return steps;
}

/**
 * Before the bank rows are written: take back the matches the server no
 * longer stands by, and the mirrored splits whose inflow the bank has
 * changed. The sync holds a bank amount change on a split row, so a mirror
 * left in place would keep the inflow at its old amount for good; taken
 * away first, the bank's amount lands, and `applyRefunds` treats the match
 * as new (mirrored again when it is a full refund, else held).
 */
export async function undoRefunds(
  plan: LedgerPlan,
  amountLands: ReadonlyMap<string, string>,
) {
  const reports: RefundReport[] = [];
  const result: Pick<RefundResult, 'unapplied' | 'held'> = {
    unapplied: 0,
    held: [],
  };
  for (const step of await decideRefundUndos(plan, amountLands)) {
    if (step.kind === 'held') {
      result.held.push({ matchId: step.matchId, reason: step.reason });
      continue;
    }
    if (step.kind === 'restore') {
      await restore(step.inflow, step.before);
      result.unapplied++;
    }
    if (step.kind !== 'report') await writeRecord(step.matchId, null);
    reports.push(step.report);
  }
  return { reports, result };
}

/**
 * After the bank rows are written: give each listed inflow its purchase's
 * category, and keep applied ones following the purchase. Returns what to
 * report.
 */
export async function applyRefunds(plan: LedgerPlan) {
  const refunds = plan.refunds ?? [];
  const reports: RefundReport[] = [];
  const result: RefundResult = {
    applied: 0,
    followed: 0,
    unapplied: 0,
    held: [],
  };
  const rows = await readRows(refunds.flatMap(e => [e.purchase, e.inflow]));
  for (const entry of refunds) {
    const purchase = rowOf(entry.purchase, rows);
    const inflow = rowOf(entry.inflow, rows);
    const report = {
      matchId: entry.matchId,
      revision: entry.revision,
      outcome: 'applied' as const,
    };
    const held = (reason: RefundHeldReason) =>
      result.held.push({ matchId: entry.matchId, reason });
    const record = await readRecord(entry.matchId);
    if (record && purchase && inflow) {
      if (inflow.is_parent) {
        await pruneLines(entry.matchId, inflow, record.applied);
      }
      if (!(await holdsApplied(inflow, record.applied))) {
        held('categorized-by-you');
        continue;
      }
      if (
        record.revision !== entry.revision &&
        entry.decidedBy === 'automatic' &&
        record.before !== null &&
        !inflow.reconciled
      ) {
        // The user matched it over a category of theirs, then took that
        // back: an automatic match over a category waits for review, as a
        // transfer's does, so the inflow gets its category back.
        await restore(inflow, record.before);
        await writeRecord(entry.matchId, null);
        result.unapplied++;
        reports.push({ ...report, outcome: 'unapplied' });
        held('categorized');
        continue;
      }
      // What holds a new match holds following too. A reconciled inflow
      // keeps what it has and is not followed.
      if (inflow.offbudget) {
        held('off-budget');
        continue;
      }
      if (inflow.transfer_id) {
        held('linked-elsewhere');
        continue;
      }
      const target = inflow.reconciled
        ? 'reconciled'
        : await targetOf(purchase, inflow);
      let applied = record.applied;
      if (typeof target === 'object' && !sameApplied(target, applied)) {
        await write(entry.matchId, inflow, target);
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
      held(reason ?? 'row-missing');
      continue;
    }
    const target = await targetOf(purchase, inflow);
    if (typeof target === 'string') {
      held(target);
      continue;
    }
    await write(entry.matchId, inflow, target);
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

export type RefundReviewRow = {
  id: string;
  account: string;
  /** YYYY-MM-DD. */
  date: string;
  amount: number;
  /** The payee's name, else what the bank called it. */
  payee: string | null;
  category: string | null;
};
export type RefundReviewState =
  /** Waits for the user: match, or not a refund. */
  | { kind: 'proposed' }
  /** An automatic match this budget applied. */
  | { kind: 'applied' }
  /** A match this budget does not apply, and why. */
  | { kind: 'held'; reason: RefundHeldReason };
export type RefundReviewItem = {
  entry: RefundReviewEntry;
  state: RefundReviewState;
  purchase: RefundReviewRow;
  inflow: RefundReviewRow;
};

async function showRows(ids: string[]) {
  const shown = new Map<string, RefundReviewRow>();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const rows = await db.all<{
      id: string;
      account: string;
      date: number;
      amount: number;
      payee_name: string | null;
      imported_payee: string | null;
      category: string | null;
    }>(
      `SELECT t.id, t.account, t.date, t.amount, p.name AS payee_name,
              t.imported_payee, t.category
         FROM v_transactions_internal t
         LEFT JOIN payees p ON p.id = t.payee
        WHERE t.id IN (${chunk.map(() => '?').join(',')})`,
      chunk,
    );
    for (const row of rows) {
      shown.set(row.id, {
        id: row.id,
        account: row.account,
        date: fromDateRepr(row.date),
        amount: row.amount,
        payee: row.payee_name || row.imported_payee || null,
        category: row.category,
      });
    }
  }
  return shown;
}

/**
 * What the review queue shows for each of the server's refund matches,
 * from the rows in this budget. A match whose rows are not here yet, or
 * that the next sync applies, is left out.
 */
export async function reviewRefunds(
  entries: readonly RefundReviewEntry[],
): Promise<RefundReviewItem[]> {
  const rows = await readRows(entries.flatMap(e => [e.purchase, e.inflow]));
  const found: Array<{
    entry: RefundReviewEntry;
    state: RefundReviewState;
    purchase: BudgetRow;
    inflow: BudgetRow;
  }> = [];
  for (const entry of entries) {
    const purchase = rowOf(entry.purchase, rows);
    const inflow = rowOf(entry.inflow, rows);
    if (!purchase || !inflow) continue;
    let state: RefundReviewState;
    if (entry.status === 'proposed') {
      state = { kind: 'proposed' };
    } else {
      const record = await readRecord(entry.matchId);
      let reason: RefundHeldReason | null;
      if (record) {
        reason = (await holdsApplied(inflow, record.applied))
          ? null
          : 'categorized-by-you';
        if (!reason) {
          found.push({ entry, state: { kind: 'applied' }, purchase, inflow });
          continue;
        }
      } else if (entry.appliedHere) {
        reason = 'applied-on-its-way';
      } else {
        reason = heldReason(entry, purchase, inflow);
        if (!reason) {
          const target = await targetOf(purchase, inflow);
          reason = typeof target === 'string' ? target : null;
        }
      }
      // Nothing holds it: the next sync applies it.
      if (!reason) continue;
      state = { kind: 'held', reason };
    }
    found.push({ entry, state, purchase, inflow });
  }
  const shown = await showRows(
    found.flatMap(f => [f.purchase.id, f.inflow.id]),
  );
  return found.flatMap(({ entry, state, purchase, inflow }) => {
    const p = shown.get(purchase.id);
    const i = shown.get(inflow.id);
    return p && i ? [{ entry, state, purchase: p, inflow: i }] : [];
  });
}

const BANK = 'big-money:';
const OPENING = 'big-money:opening:';

export type RefundCandidate = {
  /** The purchase's ID on the financial server. */
  canonicalId: string;
  /** 1: the whole purchase; 2–6: that even share; 0: another part. */
  share: number;
  purchase: RefundReviewRow;
};

/** The share an inflow is of a purchase, as the server works it out. */
export function shareOf(inflow: number, purchase: number) {
  const total = -purchase;
  if (inflow <= 0 || inflow > total) return null;
  if (inflow === total) return 1;
  for (let n = 2; n <= 6; n++) {
    const floor = Math.floor(total / n);
    const ceil = floor + (total % n === 0 ? 0 : 1);
    if (inflow === floor || inflow === ceil) return n;
  }
  return 0;
}

/**
 * "Pays back…": the purchases an inflow could pay back. Posted bank
 * outflows of at least its amount in on-budget accounts, up to
 * `PICK_WINDOW_DAYS` before it and not in a transfer: the whole purchase
 * first, then even shares, then any other part; newest first within each,
 * then by the server's ID, so every device lists them alike.
 */
export async function refundCandidates(
  inflowId: string,
): Promise<RefundCandidate[] | null> {
  const inflow = await db.first<{
    date: number;
    amount: number;
    imported_id: string | null;
  }>(
    `SELECT date, amount, imported_id FROM v_transactions_internal
      WHERE id = ? AND is_child = 0 AND tombstone = 0`,
    [inflowId],
  );
  if (
    !inflow ||
    inflow.amount <= 0 ||
    !inflow.imported_id?.startsWith(BANK) ||
    inflow.imported_id.startsWith(OPENING)
  ) {
    return null;
  }
  const until = fromDateRepr(inflow.date);
  const since = subDays(until, PICK_WINDOW_DAYS);
  const rows = await db.all<{
    id: string;
    amount: number;
    imported_id: string;
  }>(
    `SELECT t.id, t.amount, t.imported_id FROM v_transactions_internal t
       JOIN accounts a ON a.id = t.account
      WHERE t.is_child = 0 AND t.tombstone = 0 AND t.transfer_id IS NULL
        AND t.pending = 0 AND a.offbudget = 0
        AND t.amount <= ? AND t.date >= ? AND t.date <= ?
        AND t.imported_id LIKE 'big-money:%'
        AND t.imported_id NOT LIKE 'big-money:opening:%'`,
    [-inflow.amount, toDateRepr(since), inflow.date],
  );
  const shown = await showRows(rows.map(r => r.id));
  const order = (share: number) => (share === 0 ? 7 : share);
  return rows
    .flatMap(row => {
      const purchase = shown.get(row.id);
      const share = shareOf(inflow.amount, row.amount);
      return purchase && share !== null
        ? [
            {
              canonicalId: row.imported_id.slice(BANK.length),
              share,
              purchase,
            },
          ]
        : [];
    })
    .sort(
      (a, b) =>
        order(a.share) - order(b.share) ||
        b.purchase.date.localeCompare(a.purchase.date) ||
        a.canonicalId.localeCompare(b.canonicalId),
    );
}
