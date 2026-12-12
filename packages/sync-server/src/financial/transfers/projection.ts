import type {
  LedgerPlan,
  LedgerPlanTransfer,
  LedgerPlanTransferSide,
  LedgerPlanUnlink,
} from '@actual-app/core/types/models';

import type {
  FinancialAccount,
  StoredFinancialTransaction,
} from '#financial/models';

import type { TransferMatch } from './models';
import type { TransferApplied } from './repository';

// What one budget should do with the profile's transfer matches. Pure.
//
// A linked match is listed as a transfer when both of its rows are planned
// for this budget, in two different budget accounts; two bank accounts that
// feed one budget account cannot hold a transfer (D4). Every other match is
// listed as an unlink until this budget reports it undone at its revision:
// a device may have linked it without the report reaching the server, and
// only the budget can tell (it undoes only links it made).
export function transferPlan(
  plan: Pick<LedgerPlan, 'upserts'>,
  matches: readonly TransferMatch[],
  applied: ReadonlyMap<string, TransferApplied>,
  entries: readonly StoredFinancialTransaction[],
  accounts: ReadonlyMap<string, FinancialAccount>,
): { transfers: LedgerPlanTransfer[]; unlinks: LedgerPlanUnlink[] } {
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
  // A side the bank may since have removed is still a row in the budget.
  function storedSide(id: string): LedgerPlanTransferSide | null {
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

  const transfers: LedgerPlanTransfer[] = [];
  const unlinks: LedgerPlanUnlink[] = [];
  for (const match of matches) {
    const here = applied.get(match.id);
    if (match.status === 'linked') {
      const out = plannedSide(match.outTransactionId);
      const inflow = plannedSide(match.inTransactionId);
      if (!out || !inflow || out.account === inflow.account) continue;
      transfers.push({
        matchId: match.id,
        revision: match.revision,
        out,
        in: inflow,
        decidedBy: match.decidedBy === 'user' ? 'user' : 'automatic',
        linkedHere:
          here?.state === 'linked' && here.revision === match.revision,
        linkedAt: here?.state === 'linked' ? here.reportedAt : null,
      });
    } else if (
      !(here?.state === 'unlinked' && here.revision === match.revision)
    ) {
      const out = storedSide(match.outTransactionId);
      const inflow = storedSide(match.inTransactionId);
      if (!out || !inflow || out.account === inflow.account) continue;
      unlinks.push({
        matchId: match.id,
        revision: match.revision,
        out,
        in: inflow,
        linkedHere: here?.state === 'linked',
        linkedAt: here?.state === 'linked' ? here.reportedAt : null,
      });
    }
  }
  return { transfers, unlinks };
}
