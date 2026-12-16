import { getStartingBalancePayee } from '#server/accounts/payees';
import { reconcileTransactions } from '#server/accounts/sync';
import * as db from '#server/db';
import { runMutator } from '#server/mutators';
import { batchUpdateTransactions } from '#server/transactions';
import type {
  LedgerAcknowledgement,
  LedgerPlan,
  PlannedTransaction,
  TransactionEntity,
} from '#types/models';

import { readTotals, saveBankBalances } from './bank-balance';
import { decideSync } from './decide';
import type {
  BalanceCheck,
  BudgetRow,
  HeldReason,
  OpeningDecision,
  SyncDecision,
  ValuationDecision,
} from './models';
import { checkBalances, decideOpenings } from './openings';
import { applyRefunds, undoRefunds } from './refunds';
import type { RefundResult } from './refunds';
import { linkedToBankRows, linkTransfers, undoTransfers } from './transfers';
import type { TransferResult } from './transfers';
import {
  addValuations,
  decideValuations,
  guardTrackingBalances,
  guardTrackingOpenings,
  readOffBudgetAccounts,
} from './valuations';
import { removeWalletRows, writeWalletRows } from './wallet-rows';
import type { WalletRowsResult } from './wallet-rows';

export type LedgerSyncResult = {
  /** New rows written to the budget. */
  added: number;
  /** Their IDs, for automatic categorizing (W11). */
  addedIds: string[];
  /** Bank-reported rows merged into a matching hand-entered row. */
  merged: number;
  updated: number;
  removed: number;
  held: Array<{ canonicalId: string; id: string | null; reason: HeldReason }>;
  /** Transactions the plan holds back (unmapped, before the start date...). */
  excluded: number;
  /**
   * Starting Balance rows written or brought to the bank's figure. Kept apart
   * from `held`: an opening the user deleted or that an account of their own
   * does not get is a choice, not a conflict to warn about.
   */
  openings: {
    added: number;
    updated: number;
    held: OpeningDecision['held'];
  };
  /**
   * An investment account's monthly market value rows (W5.1), written or
   * brought to the broker's figure, and those held back.
   */
  valuations: {
    added: number;
    updated: number;
    held: ValuationDecision['held'];
  };
  /** Each budget account with a mapped bank account, set against the bank. */
  balances: BalanceCheck[];
  /** Transfers between the user's own accounts linked and unlinked. */
  transfers: TransferResult;
  /** Refunds and repayments given their purchase's category, and undone. */
  refunds: RefundResult;
  /** Wallet rows of linked funding matches written, updated and deleted. */
  walletRows: WalletRowsResult;
};

// SQLite limits bound parameters per statement.
const CHUNK = 400;

type RowQuery = Omit<
  BudgetRow,
  'cleared' | 'pending' | 'reconciled' | 'tombstone' | 'is_parent' | 'date'
> & {
  date: number;
  cleared: 0 | 1 | null;
  pending: 0 | 1 | null;
  reconciled: 0 | 1 | null;
  tombstone: 0 | 1 | null;
  is_parent: 0 | 1 | null;
};

/** Every top-level budget row, deleted ones included, the plan refers to. */
export async function readBudgetRows(plan: LedgerPlan): Promise<BudgetRow[]> {
  const importedIds = [
    ...plan.upserts.map(u => u.transaction.imported_id),
    ...plan.deletions.map(d => d.importedId),
    ...(plan.openings ?? []).map(o => o.transaction.imported_id),
    ...(plan.valuations ?? []).map(v => v.transaction.imported_id),
  ];
  const ids = [
    ...plan.upserts.map(u => u.actualTransactionId),
    ...plan.deletions.map(d => d.actualTransactionId),
    ...(plan.openings ?? []).map(o => o.actualTransactionId),
    ...(plan.valuations ?? []).map(v => v.actualTransactionId),
  ].filter((id): id is string => id !== null);

  const found = new Map<string, BudgetRow>();
  async function select(column: 'imported_id' | 'id', values: string[]) {
    for (let i = 0; i < values.length; i += CHUNK) {
      const chunk = values.slice(i, i + CHUNK);
      const rows = await db.all<RowQuery>(
        `SELECT id, account, imported_id, date, amount, cleared, pending,
                reconciled, tombstone, is_parent
           FROM v_transactions_internal
          WHERE is_child = 0 AND ${column} IN (${chunk.map(() => '?').join(',')})`,
        chunk,
      );
      for (const row of rows) {
        found.set(row.id, {
          id: row.id,
          account: row.account,
          imported_id: row.imported_id,
          date: db.fromDateRepr(row.date),
          amount: row.amount,
          cleared: row.cleared === 1,
          pending: row.pending === 1,
          reconciled: row.reconciled === 1,
          tombstone: row.tombstone === 1,
          is_parent: row.is_parent === 1,
        });
      }
    }
  }
  await select('imported_id', importedIds);
  await select('id', ids);
  return [...found.values()];
}

/**
 * The rows whose bank amount change this sync would write if they were not
 * split, by canonical ID: the sync's own decision, so a mirror is only
 * taken away for an amount that will land.
 */
export function amountsThatLand(
  plan: LedgerPlan,
  rows: readonly BudgetRow[],
  openAccounts: ReadonlySet<string>,
) {
  const unsplit = rows.map(r => ({ ...r, is_parent: false }));
  return new Map(
    decideSync(plan, unsplit, openAccounts)
      .updates.filter(u => u.changes.amount !== undefined)
      .map(u => [u.canonicalId, u.id]),
  );
}

export async function readOpenAccounts(): Promise<Set<string>> {
  const accounts = await db.all<{ id: string }>(
    'SELECT id FROM accounts WHERE closed = 0 AND tombstone = 0',
  );
  return new Set(accounts.map(a => a.id));
}

// Accounts holding a row the user entered or imported another way: rows with
// no import ID, or one that is not Big Money's. Such an account has a
// starting balance of its own.
async function readOwnHistory(accounts: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < accounts.length; i += CHUNK) {
    const chunk = accounts.slice(i, i + CHUNK);
    const rows = await db.all<{ account: string }>(
      `SELECT DISTINCT account FROM v_transactions_internal
        WHERE tombstone = 0 AND is_child = 0
          AND (imported_id IS NULL OR imported_id NOT LIKE 'big-money:%')
          AND account IN (${chunk.map(() => '?').join(',')})`,
      chunk,
    );
    for (const row of rows) found.add(row.account);
  }
  return found;
}

// Written like the Starting Balance row of a new account: Actual's starting
// balance payee and, on budget, its income category. Not through the import
// path, so no rule or fuzzy match touches it.
async function addOpenings(adds: OpeningDecision['adds']) {
  if (adds.length === 0) return;
  const payee = await getStartingBalancePayee();
  const offBudget = new Set(
    (
      await db.all<{ id: string }>(
        'SELECT id FROM accounts WHERE offbudget = 1 AND tombstone = 0',
      )
    ).map(a => a.id),
  );
  for (const { transaction } of adds) {
    await db.insertTransaction({
      account: transaction.account,
      amount: transaction.amount,
      date: transaction.date,
      category: offBudget.has(transaction.account) ? null : payee.category,
      payee: payee.id,
      cleared: true,
      imported_id: transaction.imported_id,
      starting_balance_flag: true,
    });
  }
}

// New rows go through Actual's import path, so the user's rules run and a
// matching hand-entered row is merged instead of duplicated.
async function addRows(adds: SyncDecision['adds']) {
  const byAccount = new Map<string, PlannedTransaction[]>();
  for (const { transaction } of adds) {
    const list = byAccount.get(transaction.account) ?? [];
    list.push(transaction);
    byAccount.set(transaction.account, list);
  }
  const addedIds = new Set<string>();
  for (const [account, transactions] of byAccount) {
    const result = await reconcileTransactions(
      account,
      transactions.map(t => ({
        account: t.account,
        date: t.date,
        amount: t.amount,
        imported_id: t.imported_id,
        imported_payee: t.imported_payee,
        payee_name: t.imported_payee,
        cleared: !t.pending,
        pending: t.pending,
      })),
      // Never bring back a row the user deleted.
      { reimportDeleted: false, matchSplitChildren: false },
    );
    for (const id of result.added) addedIds.add(id);
  }
  return addedIds;
}

// Counted from the rows themselves: Actual's import also reports the lines of
// a split it wrote or matched, which are not transactions of their own.
function countAdds(
  adds: SyncDecision['adds'],
  rows: readonly BudgetRow[],
  addedIds: ReadonlySet<string>,
) {
  const live = new Map(
    rows.filter(r => !r.tombstone).map(r => [r.imported_id, r] as const),
  );
  const added: string[] = [];
  let merged = 0;
  for (const { transaction } of adds) {
    const row = live.get(transaction.imported_id);
    if (!row) continue;
    if (addedIds.has(row.id)) added.push(row.id);
    else merged++;
  }
  return { added: added.length, addedIds: added, merged };
}

async function writeChanges(decision: SyncDecision) {
  const updated: Array<Partial<TransactionEntity> & { id: string }> = [];
  for (const { id, changes, isParent } of decision.updates) {
    updated.push({ id, ...changes });
    if (isParent) {
      // A split's children follow its date and status, never its amount.
      const { amount: _amount, ...shared } = changes;
      const children = await db.all<{ id: string }>(
        'SELECT id FROM v_transactions_internal WHERE parent_id = ? AND tombstone = 0',
        [id],
      );
      for (const child of children) updated.push({ id: child.id, ...shared });
    }
  }
  const deleted = decision.deletes.map(({ id }) => ({ id }));
  const bankLinked = await linkedToBankRows(updated.map(({ id }) => id));
  const own = updated.filter(({ id }) => !bankLinked.has(id));
  if (own.length > 0 || deleted.length > 0) {
    await batchUpdateTransactions({ updated: own, deleted });
  }
  if (bankLinked.size > 0) {
    await batchUpdateTransactions({
      updated: updated.filter(({ id }) => bankLinked.has(id)),
      runTransfers: false,
    });
  }
}

// Well under the server's MAX_ACKNOWLEDGEMENTS (10,000 entries per request),
// so each request stays small.
const ACKNOWLEDGEMENT_BATCH = 1000;

/**
 * Apply a ledger plan to the open budget, then report what was written.
 *
 * Writes come first and the acknowledgement second, so an interruption at
 * any point leaves rows that the next run finds by import ID and only
 * acknowledges: never a duplicate, never a lost row.
 */
export async function applyLedgerPlan(
  plan: LedgerPlan,
  acknowledge: (acknowledgement: LedgerAcknowledgement) => Promise<void>,
  { acknowledgementBatch = ACKNOWLEDGEMENT_BATCH } = {},
): Promise<LedgerSyncResult> {
  // The budget writes run as one mutation, like Actual's own bank sync, so
  // they do not interleave with other changes. The acknowledgement is a
  // network call and stays outside it.
  const valuations = plan.valuations ?? [];
  const {
    second,
    added,
    addedIds,
    merged,
    openingsAdded,
    secondOpenings,
    onBudgetOpenings,
    valuationsAdded,
    secondValuations,
    balances,
    undone,
    linked,
    refunds,
    refundsUndone,
    walletRows,
  } = await runMutator(async () => {
    const openAccounts = await readOpenAccounts();
    // Transfers that no longer stand are undone before any bank row
    // changes (see transfers.ts).
    const undone = await undoTransfers(plan);
    // So are refunds, and mirrors the bank's amount no longer fits (see
    // refunds.ts).
    const refundsUndone = await undoRefunds(
      plan,
      amountsThatLand(plan, await readBudgetRows(plan), openAccounts),
    );
    // And the wallet rows of funding matches that are no longer linked
    // (see wallet-rows.ts), with any link they still hold.
    const walletRowsRemoved = await removeWalletRows(plan);

    // Pass 1: add what the budget does not have.
    const before = await readBudgetRows(plan);
    // An investment account's rows go only to an off-budget account
    // (W5.1): there a market move is neither income nor spending.
    const offBudget = await readOffBudgetAccounts();
    const { openings, held: onBudgetOpenings } = guardTrackingOpenings(
      plan.openings ?? [],
      before,
      openAccounts,
      offBudget,
    );
    const first = decideSync(plan, before, openAccounts);
    const addedIds = await addRows(first.adds);
    // Whether an account has rows of its own is read once the bank's rows
    // are in: a hand-entered row Actual's import merged now carries the
    // bank's import ID and is the bank's, so the opening is written in this
    // run, not held until the next (when the balance check would offer an
    // adjustment of the same amount in between).
    const ownHistory = await readOwnHistory([
      ...new Set(openings.map(o => o.transaction.account)),
    ]);
    const firstOpenings = decideOpenings(
      openings,
      before,
      openAccounts,
      ownHistory,
      plan.upserts,
    );
    await addOpenings(firstOpenings.adds);
    const firstValuations = decideValuations(
      valuations,
      before,
      openAccounts,
      offBudget,
    );
    await addValuations(firstValuations.adds);

    // Pass 2: with every row in place (and merged rows now carrying their
    // import IDs), bring each to the bank's version and collect the
    // acknowledgements, added rows included.
    const rows = await readBudgetRows(plan);
    const second = decideSync(plan, rows, openAccounts);
    // With the same inputs as pass 1, an opening it added is found here
    // and acknowledged; one it held is held again.
    const secondOpenings = decideOpenings(
      openings,
      rows,
      openAccounts,
      ownHistory,
      plan.upserts,
    );
    const secondValuations = decideValuations(
      valuations,
      rows,
      openAccounts,
      offBudget,
    );
    await writeChanges({
      ...second,
      updates: [
        ...second.updates,
        ...secondOpenings.updates,
        ...secondValuations.updates,
      ],
    });
    // A linked funding match's wallet rows, so its transfer has its leg.
    const walletRowsWritten = await writeWalletRows(plan, openAccounts);
    // With every bank row in place, link the transfers between them.
    const linked = await linkTransfers(
      plan,
      undone.settled,
      walletRowsWritten.holds,
      walletRowsWritten.resumed,
    );
    // Then give refunds their purchase's category (see refunds.ts).
    const refunds = await applyRefunds(plan);

    // The balance check reads the budget after every write.
    // An investment account held on budget has no balance to compare.
    const onBudget = new Map<string, string[]>();
    const holdOnBudget = (account: string, financialAccountId: string) => {
      const held = onBudget.get(account) ?? [];
      if (!held.includes(financialAccountId)) held.push(financialAccountId);
      onBudget.set(account, held);
    };
    for (const { financialAccountId } of onBudgetOpenings) {
      const opening = plan.openings?.find(
        o => o.financialAccountId === financialAccountId,
      );
      if (opening) {
        holdOnBudget(opening.transaction.account, financialAccountId);
      }
    }
    const guardedBalances =
      plan.balances && guardTrackingBalances(plan.balances, onBudget);
    const planBalances = guardedBalances ?? [];
    const balances = checkBalances(
      planBalances,
      await readTotals(planBalances.map(b => b.account)),
    );
    // An opening held because another device wrote it (or this copy holds
    // a second one) is on its way: the check waits for it instead of
    // offering an adjustment that would be counted twice.
    const openingAccount = new Map(
      openings.map(o => [o.financialAccountId, o.transaction.account]),
    );
    const valuationByMonth = new Map(
      valuations.map(v => [`${v.financialAccountId}:${v.month}`, v]),
    );
    const waiting = new Set([
      ...secondOpenings.held.flatMap(({ financialAccountId, reason }) => {
        const account = openingAccount.get(financialAccountId);
        return account &&
          (reason === 'missing-row' || reason === 'duplicate-rows')
          ? [account]
          : [];
      }),
    ]);
    // So is a valuation row (W5.1), until its row is here once.
    const valuationsWaiting = new Map<string, string[]>();
    for (const { financialAccountId, month, reason } of secondValuations.held) {
      if (reason !== 'missing-row' && reason !== 'duplicate-rows') continue;
      const valuation = valuationByMonth.get(`${financialAccountId}:${month}`);
      if (!valuation) continue;
      const { account, imported_id } = valuation.transaction;
      valuationsWaiting.set(account, [
        ...(valuationsWaiting.get(account) ?? []),
        imported_id,
      ]);
    }
    // A tracking account, with the months the user reconciled away from
    // the market value, for the balance check to explain.
    const tracking = new Map<
      string,
      Array<{ importedId: string; amount: number }>
    >();
    for (const opening of openings) {
      if (opening.tracking) tracking.set(opening.transaction.account, []);
    }
    for (const { financialAccountId, month, reason } of secondValuations.held) {
      if (reason !== 'locked') continue;
      const valuation = valuationByMonth.get(`${financialAccountId}:${month}`);
      if (!valuation) continue;
      const { account, imported_id, amount } = valuation.transaction;
      tracking.get(account)?.push({ importedId: imported_id, amount });
    }
    await saveBankBalances(
      guardedBalances,
      waiting,
      valuationsWaiting,
      tracking,
    );
    return {
      second,
      ...countAdds(first.adds, rows, addedIds),
      openingsAdded: firstOpenings.adds.length,
      secondOpenings,
      onBudgetOpenings,
      valuationsAdded: firstValuations.adds.length,
      secondValuations,
      balances,
      undone,
      linked,
      refunds,
      refundsUndone,
      walletRows: {
        added: walletRowsWritten.added,
        updated: walletRowsWritten.updated,
        removed: walletRowsRemoved.removed,
        held: [...walletRowsRemoved.held, ...walletRowsWritten.held],
      },
    };
  });

  // In batches, so a first sync of a long history stays under the server's
  // limit. Each batch is recorded on its own; a failure part way leaves the
  // rest for the next run, which finds the rows by import ID.
  const entries = [
    ...second.acknowledgements.map(({ canonicalId, id }) => ({
      kind: 'transaction' as const,
      canonicalId,
      actualTransactionId: id,
    })),
    ...secondOpenings.acknowledgements.map(({ financialAccountId, id }) => ({
      kind: 'opening' as const,
      canonicalId: financialAccountId,
      actualTransactionId: id,
    })),
    ...secondValuations.acknowledgements.map(
      ({ financialAccountId, month, id }) => ({
        kind: 'valuation' as const,
        financialAccountId,
        month,
        actualTransactionId: id,
      }),
    ),
    ...second.acknowledgedDeletions.map(canonicalId => ({
      kind: 'removal' as const,
      canonicalId,
    })),
    ...[...undone.reports, ...linked.reports].map(report => ({
      kind: 'transfer' as const,
      report,
    })),
    ...[...refundsUndone.reports, ...refunds.reports].map(report => ({
      kind: 'refund' as const,
      report,
    })),
  ];
  const batch = Math.max(1, acknowledgementBatch);
  for (let start = 0; start < entries.length; start += batch) {
    const acknowledgement: LedgerAcknowledgement = {
      transactions: [],
      removals: [],
    };
    for (const entry of entries.slice(start, start + batch)) {
      if (entry.kind === 'transaction') {
        acknowledgement.transactions.push({
          canonicalId: entry.canonicalId,
          actualTransactionId: entry.actualTransactionId,
        });
      } else if (entry.kind === 'opening') {
        // Only sent when there is one, so a server older than W2.2 sees the
        // same request as before.
        (acknowledgement.openings ??= []).push({
          financialAccountId: entry.canonicalId,
          actualTransactionId: entry.actualTransactionId,
        });
      } else if (entry.kind === 'valuation') {
        // Only sent when there is one, like openings.
        (acknowledgement.valuations ??= []).push({
          financialAccountId: entry.financialAccountId,
          month: entry.month,
          actualTransactionId: entry.actualTransactionId,
        });
      } else if (entry.kind === 'transfer') {
        // Only sent when there is one, like openings.
        (acknowledgement.transfers ??= []).push(entry.report);
      } else if (entry.kind === 'refund') {
        // Only sent when there is one, like openings.
        (acknowledgement.refunds ??= []).push(entry.report);
      } else {
        acknowledgement.removals.push(entry.canonicalId);
      }
    }
    await acknowledge(acknowledgement);
  }

  return {
    added,
    addedIds,
    merged,
    updated: second.updates.length,
    removed: second.deletes.length,
    held: [
      ...second.held,
      // An add that did not land (an import rule or error dropped it) is
      // reported rather than retried within this run.
      ...second.adds.map(({ canonicalId }) => ({
        canonicalId,
        id: null,
        reason: 'not-imported' as const,
      })),
    ],
    excluded: plan.excluded.length,
    openings: {
      added: openingsAdded,
      updated: secondOpenings.updates.length,
      held: [...onBudgetOpenings, ...secondOpenings.held],
    },
    valuations: {
      added: valuationsAdded,
      updated: secondValuations.updates.length,
      held: secondValuations.held,
    },
    balances,
    transfers: {
      linked: linked.linked,
      unlinked: undone.unlinked,
      undoneByUser: undone.undoneByUser,
      held: [...undone.held, ...linked.held],
    },
    refunds: {
      ...refunds.result,
      unapplied: refundsUndone.result.unapplied + refunds.result.unapplied,
      held: [...refundsUndone.result.held, ...refunds.result.held],
    },
    walletRows,
  };
}
