import type {
  HeldListReason,
  HeldRow,
  LedgerPlan,
  PlannedTransaction,
} from '#types/models';

import { readBudgetRows, readOpenAccounts } from './coordinator';
import { decideSync } from './decide';
import type { BudgetRow } from './models';
import { decideOpenings } from './openings';

// The held list (W2.3 slice 2, plans/w2-3-held.md): the bank transactions
// the sync would hold back if it ran now, from the same decisions it makes,
// without writing anything.

const LISTED: ReadonlySet<string> = new Set<HeldListReason>([
  'locked',
  'split',
  'missing-row',
  'duplicate-rows',
  'mapping-conflict',
  'account-unavailable',
]);
function isListed(reason: string): reason is HeldListReason {
  return LISTED.has(reason);
}

function bankOf(transaction: PlannedTransaction): NonNullable<HeldRow['bank']> {
  return {
    date: transaction.date,
    amount: transaction.amount,
    pending: transaction.pending,
    payee: transaction.imported_payee,
  };
}

/**
 * The held rows for a plan and the budget rows it reads. Pure: the sync
 * calls the same `decideSync` and `decideOpenings`. A row the sync would
 * add is never held at its second pass, so the budget as it is now gives
 * the same list. Rows the user deleted, and an opening held because the
 * account has rows of its own, are the user's choice and not listed;
 * `not-imported` is only known once Actual's import runs.
 */
export function describeHeld(
  plan: LedgerPlan,
  rows: readonly BudgetRow[],
  openAccounts: ReadonlySet<string>,
): HeldRow[] {
  const byId = new Map(rows.map(row => [row.id, row]));
  // A held entry without a row ID is a copy, or two: the first live one.
  const liveCopy = (importedId: string) =>
    rows.find(row => row.imported_id === importedId && !row.tombstone) ?? null;
  // A deleted row is no row to show: the list gives no figures for it.
  const rowOf = (id: string | null, importedId: string) => {
    const row = id === null ? liveCopy(importedId) : byId.get(id);
    return row && !row.tombstone ? row : null;
  };
  const figures = (row: BudgetRow | null): HeldRow['budget'] =>
    row && { date: row.date, amount: row.amount, pending: row.pending };

  const upserts = new Map(plan.upserts.map(u => [u.canonicalId, u]));
  const deletions = new Map(plan.deletions.map(d => [d.canonicalId, d]));
  const held: HeldRow[] = [];
  for (const { canonicalId, id, reason } of decideSync(plan, rows, openAccounts)
    .held) {
    if (!isListed(reason)) continue;
    const upsert = upserts.get(canonicalId);
    if (upsert) {
      const row = rowOf(id, upsert.transaction.imported_id);
      held.push({
        kind: 'transaction',
        reason,
        key: canonicalId,
        account: row?.account ?? upsert.transaction.account,
        rowId: row?.id ?? null,
        bank: bankOf(upsert.transaction),
        budget: figures(row),
      });
      continue;
    }
    const deletion = deletions.get(canonicalId);
    if (!deletion) continue;
    const row = rowOf(id, deletion.importedId);
    held.push({
      kind: 'removal',
      reason,
      key: canonicalId,
      account: row?.account ?? null,
      rowId: row?.id ?? null,
      bank: null,
      budget: figures(row),
    });
  }

  const openings = plan.openings ?? [];
  const byAccount = new Map(openings.map(o => [o.financialAccountId, o]));
  // Own history only decides `own-history`, which is not listed.
  const { held: openingsHeld } = decideOpenings(
    openings,
    rows,
    openAccounts,
    new Set(),
    plan.upserts,
  );
  for (const { financialAccountId, id, reason } of openingsHeld) {
    const opening = byAccount.get(financialAccountId);
    if (!opening || !isListed(reason)) continue;
    const row = rowOf(id, opening.transaction.imported_id);
    held.push({
      kind: 'opening',
      reason,
      key: `opening:${financialAccountId}`,
      account: row?.account ?? opening.transaction.account,
      rowId: row?.id ?? null,
      bank: bankOf(opening.transaction),
      budget: figures(row),
    });
  }
  return held;
}

/** The held list as the budget is now, for every account or one. */
export async function readHeld(
  plan: LedgerPlan,
  account: string | null = null,
): Promise<HeldRow[]> {
  const held = describeHeld(
    plan,
    await readBudgetRows(plan),
    await readOpenAccounts(),
  );
  return account === null ? held : held.filter(h => h.account === account);
}
