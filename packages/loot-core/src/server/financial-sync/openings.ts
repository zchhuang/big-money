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
 * Openings are never acknowledged, so the bank rows of the plan (`upserts`)
 * tell whether another device has synced this account: a row the server
 * knows that this budget lacks means that device may have written the
 * opening too, so none is added until its changes arrive.
 */
export function decideOpenings(
  openings: readonly LedgerPlanOpening[],
  rows: readonly BudgetRow[],
  openAccounts: ReadonlySet<string>,
  ownHistory: ReadonlySet<string>,
  upserts: LedgerPlan['upserts'] = [],
): OpeningDecision {
  const decision: OpeningDecision = { adds: [], updates: [], held: [] };
  const ids = new Set(rows.map(r => r.id));
  const unsynced = new Set(
    upserts
      .filter(u => u.actualTransactionId && !ids.has(u.actualTransactionId))
      .map(u => u.transaction.account),
  );
  for (const opening of openings) {
    const { financialAccountId, transaction } = opening;
    const existing = findByImportedId(rows, transaction.imported_id);
    if (existing === 'ambiguous') {
      decision.held.push({
        financialAccountId,
        id: null,
        reason: 'duplicate-rows',
      });
    } else if (!existing) {
      if (!openAccounts.has(transaction.account)) {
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
    } else if (existing.tombstone) {
      decision.held.push({
        financialAccountId,
        id: existing.id,
        reason: 'deleted-by-user',
      });
    } else {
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
