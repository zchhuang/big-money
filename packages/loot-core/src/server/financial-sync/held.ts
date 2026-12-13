import { isListedHeldReason } from '#shared/held';
import type { HeldRow, LedgerPlan, PlannedTransaction } from '#types/models';

import {
  amountsThatLand,
  readBudgetRows,
  readOpenAccounts,
} from './coordinator';
import { decideSync } from './decide';
import type { BudgetRow } from './models';
import { decideOpenings } from './openings';
import { decideRefundUndos } from './refunds';
import {
  decideValuations,
  guardTrackingOpenings,
  readOffBudgetAccounts,
} from './valuations';

// The held list (W2.3 slice 2, plans/w2-3-held.md): the bank transactions
// the sync would hold back if it ran now, from the same decisions it makes,
// without writing anything.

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
 *
 * Each row comes with the budget account its bank account maps to, where
 * the plan knows it: the account whose balance differs from the bank's
 * because of it. A row the user moved is shown where it is, and counted
 * against the mapped account.
 */
function heldEntries(
  plan: LedgerPlan,
  budgetRows: readonly BudgetRow[],
  openAccounts: ReadonlySet<string>,
  /**
   * Split rows the sync takes back to one row before it writes (a mirrored
   * refund whose amount the bank changes), so their change lands.
   */
  unsplit: ReadonlySet<string> = new Set(),
  /** Off-budget accounts: an investment account's rows go only there. */
  offBudget: ReadonlySet<string> = new Set(),
): Array<{ row: HeldRow; mapped: string | null }> {
  const rows = budgetRows.map(row =>
    unsplit.has(row.id) ? { ...row, is_parent: false } : row,
  );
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
  const held: Array<{ row: HeldRow; mapped: string | null }> = [];
  for (const { canonicalId, id, reason } of decideSync(plan, rows, openAccounts)
    .held) {
    if (!isListedHeldReason(reason)) continue;
    const upsert = upserts.get(canonicalId);
    if (upsert) {
      const row = rowOf(id, upsert.transaction.imported_id);
      held.push({
        row: {
          kind: 'transaction',
          reason,
          key: canonicalId,
          account: row?.account ?? upsert.transaction.account,
          rowId: row?.id ?? null,
          bank: bankOf(upsert.transaction),
          budget: figures(row),
        },
        mapped: upsert.transaction.account,
      });
      continue;
    }
    const deletion = deletions.get(canonicalId);
    if (!deletion) continue;
    const row = rowOf(id, deletion.importedId);
    held.push({
      row: {
        kind: 'removal',
        reason,
        key: canonicalId,
        account: row?.account ?? deletion.account ?? null,
        rowId: row?.id ?? null,
        bank: null,
        budget: figures(row),
      },
      // An older server sends no account; then the row's, if there is one.
      mapped: deletion.account ?? row?.account ?? null,
    });
  }

  const byAccount = new Map(
    (plan.openings ?? []).map(o => [o.financialAccountId, o]),
  );
  // As the sync does: a tracking opening in an on-budget account is held
  // before the opening's own decisions (W5.1).
  const { openings, held: onBudgetOpenings } = guardTrackingOpenings(
    plan.openings ?? [],
    rows,
    openAccounts,
    offBudget,
  );
  // Own history only decides `own-history`, which is not listed.
  const { held: openingsHeld } = decideOpenings(
    openings,
    rows,
    openAccounts,
    new Set(),
    plan.upserts,
  );
  for (const { financialAccountId, id, reason } of [
    ...onBudgetOpenings,
    ...openingsHeld,
  ]) {
    const opening = byAccount.get(financialAccountId);
    if (!opening || !isListedHeldReason(reason)) continue;
    const row = rowOf(id, opening.transaction.imported_id);
    held.push({
      row: {
        kind: 'opening',
        reason,
        key: `opening:${financialAccountId}`,
        account: row?.account ?? opening.transaction.account,
        rowId: row?.id ?? null,
        bank: bankOf(opening.transaction),
        budget: figures(row),
      },
      mapped: opening.transaction.account,
    });
  }

  // An investment account's monthly rows (W5.1 M2), held as openings are.
  const valuations = plan.valuations ?? [];
  const byMonth = new Map(
    valuations.map(v => [`${v.financialAccountId}:${v.month}`, v]),
  );
  const { held: valuationsHeld } = decideValuations(
    valuations,
    rows,
    openAccounts,
    offBudget,
  );
  for (const { financialAccountId, month, id, reason } of valuationsHeld) {
    const valuation = byMonth.get(`${financialAccountId}:${month}`);
    if (!valuation || !isListedHeldReason(reason)) continue;
    const row = rowOf(id, valuation.transaction.imported_id);
    held.push({
      row: {
        kind: 'valuation',
        reason,
        key: `valuation:${financialAccountId}:${month}`,
        account: row?.account ?? valuation.transaction.account,
        rowId: row?.id ?? null,
        bank: bankOf(valuation.transaction),
        budget: figures(row),
      },
      mapped: valuation.transaction.account,
    });
  }
  return held;
}

/**
 * The held list as the budget is now, for every account or one. One
 * account's list is what its bank account's mapping holds, wherever the
 * rows are now (FINANCIAL_DATA, the held list).
 */
export async function readHeld(
  plan: LedgerPlan,
  account: string | null = null,
): Promise<HeldRow[]> {
  const rows = await readBudgetRows(plan);
  const openAccounts = await readOpenAccounts();
  // As the sync does before it writes: the mirrored splits it takes away.
  const steps = await decideRefundUndos(
    plan,
    amountsThatLand(plan, rows, openAccounts),
  );
  const unsplit = new Set(
    steps.flatMap(step =>
      step.kind === 'restore' && step.inflow.is_parent ? [step.inflow.id] : [],
    ),
  );
  const held = heldEntries(
    plan,
    rows,
    openAccounts,
    unsplit,
    await readOffBudgetAccounts(),
  );
  return held
    .filter(({ mapped }) => account === null || mapped === account)
    .map(({ row }) => row);
}
