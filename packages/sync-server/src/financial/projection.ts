import type {
  LedgerPlan,
  LedgerPlanBalance,
  LedgerPlanBalanceUnavailableReason,
  LedgerPlanOpening,
} from '@actual-app/core/types/models';

import type {
  AccountBalance,
  FinancialAccount,
  StoredFinancialTransaction,
} from './models';
import { actualAmount } from './money';

function importedId(canonicalId: string) {
  return `big-money:${canonicalId}`;
}

// What the plan imports for one financial account.
type Imported = { posted: number; earliest: string | null };

function bankBalance(
  acct: FinancialAccount,
  balance: AccountBalance | undefined,
  budgetCurrency: string,
): number | LedgerPlanBalanceUnavailableReason {
  if (acct.type === 'investment') return 'not-a-cash-account';
  if (!balance) return 'balance-unknown';
  if (balance.current.code !== budgetCurrency) return 'currency-mismatch';
  try {
    return actualAmount(balance.current);
  } catch {
    return 'amount-not-representable';
  }
}

// One opening per mapped account, and what the bank says each budget account
// should hold. The opening is the bank balance less the posted rows planned
// for the account, so those rows plus the opening add up to the bank.
function openingsAndBalances(
  accounts: ReadonlyMap<string, FinancialAccount>,
  imported: ReadonlyMap<string, Imported>,
  balances: ReadonlyMap<string, AccountBalance>,
  budgetCurrency: string,
  openingRows: ReadonlyMap<string, string>,
) {
  const openings: LedgerPlanOpening[] = [];
  const byActual = new Map<string, LedgerPlanBalance>();
  const mapped = [...accounts.values()]
    .filter(acct => acct.actualAccountId !== null)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const acct of mapped) {
    const actualAccountId = acct.actualAccountId as string;
    const entry = byActual.get(actualAccountId) ?? {
      account: actualAccountId,
      bankBalance: 0,
      asOf: null,
      unavailable: [],
    };
    byActual.set(actualAccountId, entry);
    const balance = balances.get(acct.id);
    const amount = bankBalance(acct, balance, budgetCurrency);
    if (typeof amount === 'string' || !balance) {
      entry.unavailable.push({
        financialAccountId: acct.id,
        reason: typeof amount === 'string' ? amount : 'balance-unknown',
      });
      continue;
    }
    if (entry.bankBalance !== null) entry.bankBalance += amount;
    if (
      entry.asOf === null ||
      Date.parse(balance.asOf) < Date.parse(entry.asOf)
    ) {
      entry.asOf = balance.asOf;
    }
    const { posted, earliest } = imported.get(acct.id) ?? {
      posted: 0,
      earliest: null,
    };
    const candidates = [acct.importStartDate, earliest].filter(
      (date): date is string => date !== null,
    );
    openings.push({
      financialAccountId: acct.id,
      actualTransactionId: openingRows.get(acct.id) ?? null,
      transaction: {
        account: actualAccountId,
        date:
          candidates.length > 0
            ? candidates.sort()[0]
            : new Date(balance.asOf).toISOString().slice(0, 10),
        amount: amount - posted,
        imported_id: importedId(`opening:${acct.id}`),
        imported_payee: 'Starting Balance',
        pending: false,
      },
    });
  }
  const result = [...byActual.values()].sort((a, b) =>
    a.account < b.account ? -1 : a.account > b.account ? 1 : 0,
  );
  for (const entry of result) {
    if (entry.unavailable.length > 0) {
      entry.bankBalance = null;
      entry.asOf = null;
    }
  }
  return { openings, balances: result };
}

// Pure conversion: no database, provider calls, or ledger mutations.
// `balances` holds the latest bank balance of each account that has one, and
// `openingRows` the budget row acknowledged for each account's opening.
export function buildLedgerProjection(
  entries: readonly StoredFinancialTransaction[],
  accounts: ReadonlyMap<string, FinancialAccount>,
  budgetCurrency: string,
  balances: ReadonlyMap<string, AccountBalance> = new Map(),
  openingRows: ReadonlyMap<string, string> = new Map(),
): LedgerPlan {
  const plan: LedgerPlan = {
    upserts: [],
    deletions: [],
    excluded: [],
  };
  const imported = new Map<string, Imported>();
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
          account: acct.actualAccountId,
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
    const totals = imported.get(acct.id) ?? { posted: 0, earliest: null };
    if (value.status !== 'pending') totals.posted += amount;
    if (totals.earliest === null || value.date < totals.earliest) {
      totals.earliest = value.date;
    }
    imported.set(acct.id, totals);
  }
  return {
    ...plan,
    ...openingsAndBalances(
      accounts,
      imported,
      balances,
      budgetCurrency,
      openingRows,
    ),
  };
}
