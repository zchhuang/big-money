import type {
  Adoption,
  HeldReason,
  HistoryPreview,
  Overlap,
} from '@actual-app/core/server/financial-sync/history-preview';
import * as monthUtils from '@actual-app/core/shared/months';

/**
 * The person's choice for each overlap, by its index: the ID of the budget
 * row to keep, null to add the bank's transaction as new, or undefined while
 * a `choose` overlap waits for them.
 */
export type Decisions = Record<number, string | null | undefined>;

/** A unique pair is kept by default; a `choose` waits for the person. */
export function initialDecisions(overlaps: readonly Overlap[]): Decisions {
  return Object.fromEntries(
    overlaps.map((overlap, index) => [
      index,
      overlap.kind === 'adopt'
        ? overlap.rows[0].id
        : overlap.kind === 'choose'
          ? undefined
          : null,
    ]),
  );
}

/** The rows to keep, as the map request takes them. */
export function adoptions(
  overlaps: readonly Overlap[],
  decisions: Decisions,
): Adoption[] {
  return overlaps.flatMap((overlap, index) => {
    const rowId = decisions[index];
    if (overlap.kind !== 'adopt' && overlap.kind !== 'choose') return [];
    if (!rowId) return [];
    return [{ importedId: overlap.transaction.imported_id, rowId }];
  });
}

/** Whether a `choose` overlap still waits for the person. */
export function isUndecided(
  overlaps: readonly Overlap[],
  decisions: Decisions,
): boolean {
  return overlaps.some(
    (overlap, index) =>
      overlap.kind === 'choose' && decisions[index] === undefined,
  );
}

/**
 * The start date that leaves every overlap out: the day after the latest
 * of its rows and the bank's transactions. Null when nothing overlaps.
 */
export function startAfter(overlaps: readonly Overlap[]): string | null {
  const dates = overlaps.flatMap(overlap => [
    overlap.transaction.date,
    ...overlap.rows.map(row => row.date),
  ]);
  if (dates.length === 0) return null;
  const latest = dates.reduce((a, b) => (a > b ? a : b));
  return monthUtils.addDays(latest, 1);
}

/**
 * What the next sync does with an overlap the person cannot keep:
 * - `merge`: Actual's import merges it into the budget row, a hand-entered
 *   one (`merge-split` when that row is a split);
 * - `left-out`: the budget row is reconciled, and Actual's import skips the
 *   bank's transaction;
 * - `beside`: the bank's transaction is added next to the budget row.
 */
export type Outcome = 'merge' | 'merge-split' | 'left-out' | 'beside';

export function outcomeOf(overlap: Overlap): Outcome {
  const [row] = overlap.rows;
  // Only a row with no import ID is one Actual's import merges into.
  if (overlap.rows.length === 1 && row.importedId === null) {
    if (overlap.reasons?.includes('reconciled')) return 'left-out';
    return row.split ? 'merge-split' : 'merge';
  }
  return 'beside';
}

/**
 * The account after the import, given the person's choices:
 * - `ownRemains`: a row of the user's own stays, so the sync keeps the
 *   account's own starting balance and writes no opening;
 * - `merged`: a hand-entered row merges. The sync reads the account before
 *   the merge gives it the bank's ID, so it writes the opening one sync
 *   later;
 * - `account`: its posted balance, in hundredths, without that opening;
 * - `pending`: its pending rows, apart, as the balance check keeps them.
 * A kept or merged row takes the bank's transaction; any other bank
 * transaction is added, except one Actual's import leaves out.
 */
export function afterImport(
  preview: Pick<HistoryPreview, 'ownRowsOutside' | 'balances'>,
  overlaps: readonly Overlap[],
  decisions: Decisions,
): { ownRemains: boolean; merged: boolean; account: number; pending: number } {
  const rows = new Set<string>();
  const taken = new Set<string>();
  let merged = false;
  let posted = 0;
  let pending = 0;
  function notAdded({ transaction }: Overlap) {
    if (transaction.pending) pending += transaction.amount;
    else posted += transaction.amount;
  }
  overlaps.forEach((overlap, index) => {
    for (const row of overlap.rows) rows.add(row.id);
    if (overlap.kind === 'adopt' || overlap.kind === 'choose') {
      const kept = decisions[index];
      if (kept) {
        taken.add(kept);
        notAdded(overlap);
      }
      return;
    }
    const outcome = outcomeOf(overlap);
    if (outcome === 'merge' || outcome === 'merge-split') {
      taken.add(overlap.rows[0].id);
      merged = true;
      notAdded(overlap);
    } else if (outcome === 'left-out') {
      notAdded(overlap);
    }
  });
  const { balances } = preview;
  return {
    ownRemains:
      preview.ownRowsOutside > 0 || [...rows].some(id => !taken.has(id)),
    merged,
    account: balances.account + balances.adds + balances.follows - posted,
    pending: balances.pending - pending,
  };
}

/** Whether the target account follows Actual's own bank sync. */
export function isBankSyncHeld(overlap: Overlap): boolean {
  return overlap.reasons?.includes('actual-bank-sync') ?? false;
}

export type { HeldReason };
