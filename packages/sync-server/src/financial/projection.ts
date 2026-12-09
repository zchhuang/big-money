import type { LedgerPlan } from '@actual-app/core/types/models';

import type { FinancialAccount, StoredFinancialTransaction } from './models';
import { actualAmount } from './money';

function importedId(canonicalId: string) {
  return `big-money:${canonicalId}`;
}

// Pure conversion: no database, provider calls, or ledger mutations.
export function buildLedgerProjection(
  entries: readonly StoredFinancialTransaction[],
  accounts: ReadonlyMap<string, FinancialAccount>,
  budgetCurrency: string,
): LedgerPlan {
  const plan: LedgerPlan = {
    upserts: [],
    deletions: [],
    excluded: [],
  };
  for (const {
    value,
    actualTransactionId,
    removalAcknowledged,
    removalExcluded,
  } of entries) {
    if (value.verification === 'unverified') {
      plan.excluded.push({ canonicalId: value.id, reason: 'unverified' });
      continue;
    }
    const acct = accounts.get(value.accountId);
    if (!acct) throw new Error('financial-account-not-found');
    if (value.status === 'removed') {
      // Listed even when no row was ever acknowledged (one may have been
      // written before an interrupted sync) and after the removal is
      // acknowledged (a row may still arrive from another device). An
      // unmapped account's removals are not listed, even though it may have
      // rows in this budget from when it was mapped (before a migration
      // rollback or an ownership change dropped its link); those rows stay
      // until the account is mapped here again.
      //
      // Not listed either: a removal recorded while the account had no link
      // in this budget (removalExcluded, set when it is mapped here), or one
      // of a transaction before the start date that this mapping never
      // linked. Rows like that are the user's own, kept from an earlier
      // mapping. A removal still pending from before an unmap keeps its link
      // and is listed.
      const isBeforeStart =
        acct.importStartDate !== null &&
        value.date < acct.importStartDate &&
        !actualTransactionId;
      if (acct.actualAccountId && !removalExcluded && !isBeforeStart) {
        plan.deletions.push({
          canonicalId: value.id,
          actualTransactionId,
          importedId: importedId(value.id),
          removalAcknowledged,
        });
      }
      continue;
    }
    if (!acct.actualAccountId) {
      plan.excluded.push({
        canonicalId: value.id,
        reason: 'unmapped-account',
      });
      continue;
    }
    // A row already written keeps following the bank: a later start date
    // only keeps new rows out.
    if (
      acct.importStartDate !== null &&
      value.date < acct.importStartDate &&
      !actualTransactionId
    ) {
      plan.excluded.push({
        canonicalId: value.id,
        reason: 'before-import-start',
      });
      continue;
    }
    if (value.amount.code !== budgetCurrency) {
      plan.excluded.push({
        canonicalId: value.id,
        reason: 'currency-mismatch',
      });
      continue;
    }
    let amount: number;
    try {
      amount = actualAmount(value.amount);
    } catch {
      plan.excluded.push({
        canonicalId: value.id,
        reason: 'amount-not-representable',
      });
      continue;
    }
    plan.upserts.push({
      canonicalId: value.id,
      actualTransactionId,
      transaction: {
        account: acct.actualAccountId,
        date: value.date,
        amount,
        imported_id: importedId(value.id),
        imported_payee: value.description,
        pending: value.status === 'pending',
      },
    });
  }
  return plan;
}
