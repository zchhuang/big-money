import type {
  LedgerPlan,
  LedgerPlanRefund,
  LedgerPlanRefundUndo,
  LedgerPlanTransferSide,
  RefundReviewEntry,
} from '@actual-app/core/types/models';

import type {
  FinancialAccount,
  StoredFinancialTransaction,
} from '#financial/models';

import type { RefundMatch } from './models';
import type { RefundApplied } from './repository';

// What one budget should do with the profile's refund matches. Pure.
//
// A linked match is listed when both of its rows are planned for this
// budget: the budget gives the inflow the purchase's category. Every other
// match is listed as an undo until this budget reports it unapplied at its
// revision: a device may have applied it without the report reaching the
// server, and only the budget can tell.
export function refundPlan(
  plan: Pick<LedgerPlan, 'upserts'>,
  matches: readonly RefundMatch[],
  applied: ReadonlyMap<string, RefundApplied>,
  entries: readonly StoredFinancialTransaction[],
  accounts: ReadonlyMap<string, FinancialAccount>,
): { refunds: LedgerPlanRefund[]; refundUndos: LedgerPlanRefundUndo[] } {
  const planned = new Map(plan.upserts.map(u => [u.canonicalId, u]));
  const stored = new Map(entries.map(e => [e.value.id, e]));
  function plannedSide(id: string): LedgerPlanTransferSide | null {
    const upsert = planned.get(id);
    return upsert
      ? {
          canonicalId: id,
          actualTransactionId: upsert.actualTransactionId,
          importedId: upsert.transaction.imported_id,
          account: upsert.transaction.account,
        }
      : null;
  }
  const side = (id: string) => storedSide(id, stored, accounts);

  const refunds: LedgerPlanRefund[] = [];
  const refundUndos: LedgerPlanRefundUndo[] = [];
  for (const match of matches) {
    const here = applied.get(match.id);
    if (match.status === 'linked') {
      const purchase = plannedSide(match.purchaseTransactionId);
      const inflow = plannedSide(match.inflowTransactionId);
      if (!purchase || !inflow) continue;
      refunds.push({
        matchId: match.id,
        revision: match.revision,
        kind: match.kind,
        purchase,
        inflow,
        decidedBy: match.decidedBy === 'user' ? 'user' : 'automatic',
        appliedHere:
          here?.state === 'applied' && here.revision === match.revision,
        appliedAt: here?.state === 'applied' ? here.reportedAt : null,
      });
    } else if (
      !(here?.state === 'unapplied' && here.revision === match.revision)
    ) {
      const purchase = side(match.purchaseTransactionId);
      const inflow = side(match.inflowTransactionId);
      if (!purchase || !inflow) continue;
      refundUndos.push({
        matchId: match.id,
        revision: match.revision,
        kind: match.kind,
        purchase,
        inflow,
        appliedHere: here?.state === 'applied',
        appliedAt: here?.state === 'applied' ? here.reportedAt : null,
      });
    }
  }
  return { refunds, refundUndos };
}

// A row the bank may since have removed is still a row in the budget.
function storedSide(
  id: string,
  stored: ReadonlyMap<string, StoredFinancialTransaction>,
  accounts: ReadonlyMap<string, FinancialAccount>,
): LedgerPlanTransferSide | null {
  const entry = stored.get(id);
  const account = entry && accounts.get(entry.value.accountId);
  return entry && account?.actualAccountId
    ? {
        canonicalId: id,
        actualTransactionId: entry.actualTransactionId,
        importedId: `big-money:${id}`,
        account: account.actualAccountId,
      }
    : null;
}

/**
 * The matches one budget's review queue lists: every proposal, and every
 * link the user has not decided, whose two rows are mapped in the budget.
 * Pure.
 */
export function refundReview(
  matches: readonly RefundMatch[],
  applied: ReadonlyMap<string, RefundApplied>,
  entries: readonly StoredFinancialTransaction[],
  accounts: ReadonlyMap<string, FinancialAccount>,
): RefundReviewEntry[] {
  const stored = new Map(entries.map(e => [e.value.id, e]));
  const review: RefundReviewEntry[] = [];
  for (const match of matches) {
    const listed =
      match.status === 'proposed' ||
      (match.status === 'linked' && match.decidedBy !== 'user');
    if (!listed) continue;
    const purchase = storedSide(match.purchaseTransactionId, stored, accounts);
    const inflow = storedSide(match.inflowTransactionId, stored, accounts);
    if (!purchase || !inflow) continue;
    const here = applied.get(match.id);
    review.push({
      matchId: match.id,
      revision: match.revision,
      kind: match.kind,
      status: match.status as RefundReviewEntry['status'],
      decidedBy: match.decidedBy,
      signals: match.evidence.signals,
      share: match.evidence.share,
      unique: match.evidence.unique,
      purchase,
      inflow,
      appliedHere:
        here?.state === 'applied' && here.revision === match.revision,
      appliedAt: here?.state === 'applied' ? here.reportedAt : null,
    });
  }
  return review;
}
