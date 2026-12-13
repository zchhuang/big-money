import type {
  LedgerPlan,
  LedgerPlanBalance,
  LedgerPlanBalanceUnavailableReason,
  LedgerPlanOpening,
  LedgerPlanValuation,
} from '@actual-app/core/types/models';

import type {
  AccountBalance,
  FinancialAccount,
  StoredFinancialTransaction,
} from './models';
import { actualAmount } from './money';
import type { TrackingRows } from './portfolio/tracking';

/**
 * An investment account's tracking rows, from its value history, and when
 * its latest snapshot was last read.
 */
export type Tracking = {
  rows: TrackingRows | 'value-incomplete';
  asOf: string;
};

function importedId(canonicalId: string) {
  return `big-money:${canonicalId}`;
}

// What the plan imports for one financial account.
type Imported = { posted: number; earliest: string | null };

function bankBalance(
  balance: AccountBalance | undefined,
  budgetCurrency: string,
): number | LedgerPlanBalanceUnavailableReason {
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
  tracking: ReadonlyMap<string, Tracking>,
  valuationRows: ReadonlyMap<string, string>,
) {
  const openings: LedgerPlanOpening[] = [];
  const valuations: LedgerPlanValuation[] = [];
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
    if (acct.type === 'investment') {
      // Its balance is its holdings' value: an opening for the first
      // snapshot, then a row per month of change (W5.1).
      const planned = trackingPlan(
        acct,
        actualAccountId,
        tracking.get(acct.id),
        budgetCurrency,
        openingRows,
        valuationRows,
      );
      if ('reason' in planned) {
        entry.unavailable.push({
          financialAccountId: acct.id,
          reason: planned.reason,
        });
        continue;
      }
      openings.push(planned.opening);
      valuations.push(...planned.valuations);
      if (planned.incomplete) {
        // Rows are still kept up to date, but the value is not known.
        entry.unavailable.push({
          financialAccountId: acct.id,
          reason: 'value-incomplete',
        });
        continue;
      }
      if (entry.bankBalance !== null) entry.bankBalance += planned.balance;
      if (
        entry.asOf === null ||
        Date.parse(planned.asOf) < Date.parse(entry.asOf)
      ) {
        entry.asOf = planned.asOf;
      }
      continue;
    }
    const balance = balances.get(acct.id);
    const amount = bankBalance(balance, budgetCurrency);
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
  return { openings, balances: result, valuations };
}

// An investment account's opening, valuation rows and balance, in Actual's
// hundredths; or why there are none.
function trackingPlan(
  acct: FinancialAccount,
  actualAccountId: string,
  tracked: Tracking | undefined,
  budgetCurrency: string,
  openingRows: ReadonlyMap<string, string>,
  valuationRows: ReadonlyMap<string, string>,
):
  | {
      balance: number;
      asOf: string;
      opening: LedgerPlanOpening;
      valuations: LedgerPlanValuation[];
      incomplete: boolean;
    }
  | { reason: LedgerPlanBalanceUnavailableReason } {
  if (!tracked) return { reason: 'balance-unknown' };
  if (acct.currency.code !== budgetCurrency) {
    return { reason: 'currency-mismatch' };
  }
  const hundredths = (minor: bigint) =>
    actualAmount({ ...acct.currency, minor: minor.toString() });
  const { rows, asOf } = tracked;
  if (rows === 'value-incomplete') return { reason: rows };
  const valuation = (
    month: string,
    date: string,
    minor: bigint,
    incomplete: boolean,
  ): LedgerPlanValuation => ({
    financialAccountId: acct.id,
    month,
    actualTransactionId:
      valuationRows.get(valuationKey(acct.id, month)) ?? null,
    transaction: {
      account: actualAccountId,
      date,
      amount: hundredths(minor),
      imported_id: importedId(`valuation:${acct.id}:${month}`),
      imported_payee: VALUATION_PAYEE,
      pending: false,
    },
    ...(incomplete && { incomplete }),
  });
  try {
    const valuations = rows.months.map(({ month, date, minor, incomplete }) =>
      valuation(month, date, minor, incomplete),
    );
    // A month written before and no longer in the history (a restated
    // history, or a first read now later) is set back to 0.
    const planned = new Set(rows.months.map(m => m.month));
    for (const key of valuationRows.keys()) {
      const month = key.slice(acct.id.length + 1);
      if (
        key.startsWith(`${acct.id}:`) &&
        /^\d{4}-\d{2}$/.test(month) &&
        !planned.has(month)
      ) {
        valuations.push(valuation(month, `${month}-01`, 0n, false));
      }
    }
    valuations.sort((a, b) => (a.month < b.month ? -1 : 1));
    return {
      incomplete: rows.incomplete,
      balance: hundredths(rows.latest),
      asOf,
      opening: {
        financialAccountId: acct.id,
        tracking: true,
        actualTransactionId: openingRows.get(acct.id) ?? null,
        transaction: {
          account: actualAccountId,
          date: rows.opening.date,
          amount: hundredths(rows.opening.minor),
          imported_id: importedId(`opening:${acct.id}`),
          imported_payee: 'Starting Balance',
          pending: false,
        },
      },
      valuations,
    };
  } catch {
    return { reason: 'amount-not-representable' };
  }
}

/** The payee of a valuation row. */
export const VALUATION_PAYEE = 'Market value change';

/** How a valuation row's acknowledged budget row is looked up. */
export function valuationKey(accountId: string, month: string) {
  return `${accountId}:${month}`;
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
  tracking: ReadonlyMap<string, Tracking> = new Map(),
  valuationRows: ReadonlyMap<string, string> = new Map(),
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
      tracking,
      valuationRows,
    ),
  };
}
