// Opening rows and the balance check: the budget side of the plan's
// `openings` and `balances` (docs/big-money/FINANCIAL_DATA.md, Bank balances).
import type {
  LedgerPlan,
  LedgerPlanBalance,
  LedgerPlanOpening,
} from '#types/models';

import { decideBankChange, findByImportedId } from './decide';
import type { BalanceCheck, BudgetRow, OpeningDecision } from './models';

/**
 * Decide what to write for each opening row. Pure, like `decideSync`.
 *
 * An opening follows the bank as other bank rows do (user decision D1,
 * 2026-12-11): the bank owns its amount and date until the user reconciles
 * it; payee, category and notes are the user's; a deleted one stays deleted.
 * It is added only to an account that holds no rows of the user's own
 * (`ownHistory`, decision D2), and not at all when it would be zero.
 *
 * Openings are acknowledged like bank rows. When the server knows the
 * opening's row and this budget lacks it, another device wrote it and this
 * budget has not received it yet: it is held `missing-row`, never written
 * twice. Before any acknowledgement, a bank row of the plan that the server
 * knows and this budget lacks (`upserts`) means the same for its account.
 */
// The row holding an opening. The row the server acknowledged is the
// opening whenever this budget has it, deleted or not, whatever copies carry
// its import ID. Without it, a live row with the import ID is a second copy
// (the acknowledged one has not arrived), so the lookup is ambiguous.
function findOpeningRow(
  rows: readonly BudgetRow[],
  actualTransactionId: string | null,
  importedId: string,
): BudgetRow | 'ambiguous' | undefined {
  if (!actualTransactionId) return findByImportedId(rows, importedId);
  const acknowledged = rows.find(r => r.id === actualTransactionId);
  if (acknowledged) return acknowledged;
  return rows.some(r => r.imported_id === importedId && !r.tombstone)
    ? 'ambiguous'
    : undefined;
}

export function decideOpenings(
  openings: readonly LedgerPlanOpening[],
  rows: readonly BudgetRow[],
  openAccounts: ReadonlySet<string>,
  ownHistory: ReadonlySet<string>,
  upserts: LedgerPlan['upserts'] = [],
): OpeningDecision {
  const decision: OpeningDecision = {
    adds: [],
    updates: [],
    acknowledgements: [],
    held: [],
  };
  const ids = new Set(rows.map(r => r.id));
  const unsynced = new Set(
    upserts
      .filter(u => u.actualTransactionId && !ids.has(u.actualTransactionId))
      .map(u => u.transaction.account),
  );
  for (const opening of openings) {
    const { financialAccountId, actualTransactionId, transaction } = opening;
    const existing = findOpeningRow(
      rows,
      actualTransactionId,
      transaction.imported_id,
    );
    if (existing === 'ambiguous') {
      decision.held.push({
        financialAccountId,
        id: null,
        reason: 'duplicate-rows',
      });
    } else if (!existing) {
      if (actualTransactionId) {
        decision.held.push({
          financialAccountId,
          id: actualTransactionId,
          reason: 'missing-row',
        });
      } else if (!openAccounts.has(transaction.account)) {
        decision.held.push({
          financialAccountId,
          id: null,
          reason: 'account-unavailable',
        });
      } else if (unsynced.has(transaction.account)) {
        decision.held.push({
          financialAccountId,
          id: null,
          reason: 'missing-row',
        });
      } else if (ownHistory.has(transaction.account)) {
        decision.held.push({
          financialAccountId,
          id: null,
          reason: 'own-history',
        });
      } else if (transaction.amount !== 0) {
        decision.adds.push(opening);
      }
    } else {
      // Acknowledged even when the user deleted it, so no other device
      // writes another.
      if (!actualTransactionId) {
        decision.acknowledgements.push({ financialAccountId, id: existing.id });
      }
      if (existing.tombstone) {
        decision.held.push({
          financialAccountId,
          id: existing.id,
          reason: 'deleted-by-user',
        });
        continue;
      }
      const change = decideBankChange(existing, transaction, openAccounts);
      if (change === null) continue;
      if ('reason' in change) {
        decision.held.push({ financialAccountId, id: existing.id, ...change });
      } else {
        decision.updates.push({
          canonicalId: `opening:${financialAccountId}`,
          id: existing.id,
          changes: change.changes,
          isParent: existing.is_parent,
        });
      }
    }
  }
  return decision;
}

/**
 * Set each budget account's balance against the bank's. Pending rows are
 * left out of the comparison, as the bank's current balance leaves them out,
 * and reported apart.
 */
export function checkBalances(
  balances: readonly LedgerPlanBalance[],
  totals: ReadonlyMap<string, { posted: number; pending: number }>,
): BalanceCheck[] {
  return balances.map(balance => {
    const { posted, pending } = totals.get(balance.account) ?? {
      posted: 0,
      pending: 0,
    };
    return {
      ...balance,
      budgetBalance: posted,
      pending,
      difference:
        balance.bankBalance === null ? null : posted - balance.bankBalance,
    };
  });
}
