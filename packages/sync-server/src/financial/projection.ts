import type {
  FinancialAccount,
  LedgerProjection,
  StoredFinancialTransaction,
} from './models';
import { actualAmount } from './money';

function importedId(canonicalId: string) {
  return `big-money:${canonicalId}`;
}

// Pure conversion: no database, provider calls, or ledger mutations.
export function buildLedgerProjection(
  entries: readonly StoredFinancialTransaction[],
  accounts: ReadonlyMap<string, FinancialAccount>,
  budgetCurrency: string,
): LedgerProjection {
  const plan: LedgerProjection = {
    upserts: [],
    deletions: [],
    excluded: [],
  };
  for (const { value, actualTransactionId, removalAcknowledged } of entries) {
    if (value.verification === 'unverified') {
      plan.excluded.push({ canonicalId: value.id, reason: 'unverified' });
      continue;
    }
    const acct = accounts.get(value.accountId);
    if (!acct) throw new Error('financial-account-not-found');
    if (value.status === 'removed') {
      // Listed until the app reports the row gone, even when no row was ever
      // acknowledged: one may have been written before an interrupted sync.
      // An unmapped account can never have had a row written.
      if (!removalAcknowledged && acct.actualAccountId) {
        plan.deletions.push({
          canonicalId: value.id,
          actualTransactionId,
          importedId: importedId(value.id),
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
