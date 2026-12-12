// An investment account's tracking rows (W5.1 M2): the budget side of the
// plan's `valuations`, and the guard that keeps them, and an investment
// account's Starting Balance, out of on-budget accounts
// (docs/big-money/FINANCIAL_DATA.md, Tracking accounts).
import { createPayee } from '#server/accounts/payees';
import * as db from '#server/db';
import type {
  LedgerPlanBalance,
  LedgerPlanOpening,
  LedgerPlanValuation,
} from '#types/models';

import type { BudgetRow, OpeningDecision, ValuationDecision } from './models';
import { decideOpenings } from './openings';

/**
 * What the user reads on a valuation row, so the row says what it holds
 * until W5.2 imports investment activity: a contribution or withdrawal lands
 * in the month's change, not as a transfer.
 */
export const VALUATION_NOTES =
  'Change in market value. Until investment activity is imported, this also includes money added to or taken out of the account.';

function key({ financialAccountId, month }: LedgerPlanValuation) {
  return `${financialAccountId}:${month}`;
}

/**
 * Decide what to write for each valuation row. Pure. A valuation row
 * follows the broker as an opening follows the bank (openings.ts): found by
 * the row the server acknowledged or by import ID, held when the user
 * reconciled, split or deleted it, when another device's copy has not
 * arrived, or when two copies exist; never added when it would be zero. It
 * never waits for the account's own history: each month's change stands on
 * its own. A month whose change is unknown (`incomplete`) is held
 * `value-incomplete`, its row neither written nor changed. A row for an
 * on-budget account is not decided at all: the account's opening is held
 * `on-budget` once for it (`guardTrackingOpenings`).
 */
export function decideValuations(
  valuations: readonly LedgerPlanValuation[],
  rows: readonly BudgetRow[],
  openAccounts: ReadonlySet<string>,
  offBudget: ReadonlySet<string>,
): ValuationDecision {
  const decision: ValuationDecision = {
    adds: [],
    updates: [],
    acknowledgements: [],
    held: [],
  };
  const byKey = new Map<string, LedgerPlanValuation>();
  const followed: LedgerPlanOpening[] = [];
  for (const valuation of valuations) {
    const { financialAccountId, month, transaction } = valuation;
    if (
      openAccounts.has(transaction.account) &&
      !offBudget.has(transaction.account)
    ) {
      continue;
    }
    if (valuation.incomplete) {
      const row = rows.find(
        r => r.imported_id === transaction.imported_id && !r.tombstone,
      );
      decision.held.push({
        financialAccountId,
        month,
        id: valuation.actualTransactionId ?? row?.id ?? null,
        reason: 'value-incomplete',
      });
      continue;
    }
    byKey.set(key(valuation), valuation);
    // Keyed like an opening, so the opening's decisions apply as they are.
    followed.push({
      financialAccountId: key(valuation),
      actualTransactionId: valuation.actualTransactionId,
      transaction,
    });
  }
  const openings = decideOpenings(followed, rows, openAccounts, new Set());
  const of = (k: string) => {
    const valuation = byKey.get(k);
    if (!valuation) throw new Error(`unknown valuation ${k}`);
    return valuation;
  };
  for (const add of openings.adds) {
    decision.adds.push(of(add.financialAccountId));
  }
  for (const update of openings.updates) {
    decision.updates.push({
      ...update,
      canonicalId: `valuation:${update.canonicalId.replace(/^opening:/, '')}`,
    });
  }
  for (const { financialAccountId, id } of openings.acknowledgements) {
    const { financialAccountId: account, month } = of(financialAccountId);
    decision.acknowledgements.push({ financialAccountId: account, month, id });
  }
  for (const { financialAccountId, id, reason } of openings.held) {
    // Never decided without own history.
    if (reason === 'own-history') continue;
    const { financialAccountId: account, month } = of(financialAccountId);
    decision.held.push({ financialAccountId: account, month, id, reason });
  }
  return decision;
}

/**
 * The plan's openings with an investment account's Starting Balance taken
 * out when its account is on budget: there it would count as income. A
 * closed or missing account is left to the opening's own decision
 * (`account-unavailable`).
 */
export function guardTrackingOpenings(
  openings: readonly LedgerPlanOpening[],
  rows: readonly BudgetRow[],
  openAccounts: ReadonlySet<string>,
  offBudget: ReadonlySet<string>,
): { openings: LedgerPlanOpening[]; held: OpeningDecision['held'] } {
  const held: OpeningDecision['held'] = [];
  const kept = openings.filter(opening => {
    const { account } = opening.transaction;
    if (
      !opening.tracking ||
      !openAccounts.has(account) ||
      offBudget.has(account)
    ) {
      return true;
    }
    const row = rows.find(
      r => r.imported_id === opening.transaction.imported_id && !r.tombstone,
    );
    held.push({
      financialAccountId: opening.financialAccountId,
      id: opening.actualTransactionId ?? row?.id ?? null,
      reason: 'on-budget',
    });
    return false;
  });
  return { openings: kept, held };
}

/**
 * The plan's balances with an on-budget investment account's taken out of
 * the comparison: its value is not in the budget, so an adjustment would
 * add it as income. `onBudget` maps each budget account to the financial
 * accounts held `on-budget` in it.
 */
export function guardTrackingBalances(
  balances: readonly LedgerPlanBalance[],
  onBudget: ReadonlyMap<string, readonly string[]>,
): LedgerPlanBalance[] {
  return balances.map(balance => {
    const held = onBudget.get(balance.account);
    if (!held) return balance;
    return {
      ...balance,
      bankBalance: null,
      asOf: null,
      unavailable: [
        ...balance.unavailable.filter(
          u => !held.includes(u.financialAccountId),
        ),
        ...held.map(financialAccountId => ({
          financialAccountId,
          reason: 'on-budget' as const,
        })),
      ],
    };
  });
}

export async function readOffBudgetAccounts(): Promise<Set<string>> {
  const accounts = await db.all<{ id: string }>(
    'SELECT id FROM accounts WHERE offbudget = 1 AND tombstone = 0',
  );
  return new Set(accounts.map(a => a.id));
}

/**
 * Written straight to the budget, like an opening: no rule or fuzzy match
 * runs on it. Its payee is the plan's ("Market value change") and its notes
 * say what the change includes. Off budget, so no category.
 */
export async function addValuations(adds: ValuationDecision['adds']) {
  if (adds.length === 0) return;
  const payees = new Map<string, string>();
  for (const { transaction } of adds) {
    let payee = payees.get(transaction.imported_payee);
    if (!payee) {
      payee = await createPayee(transaction.imported_payee);
      payees.set(transaction.imported_payee, payee);
    }
    await db.insertTransaction({
      account: transaction.account,
      amount: transaction.amount,
      date: transaction.date,
      category: null,
      payee,
      notes: VALUATION_NOTES,
      cleared: true,
      imported_id: transaction.imported_id,
    });
  }
}
