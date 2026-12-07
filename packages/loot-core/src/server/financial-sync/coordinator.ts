import { reconcileTransactions } from '#server/accounts/sync';
import * as db from '#server/db';
import { batchUpdateTransactions } from '#server/transactions';
import type { LedgerAcknowledgement, TransactionEntity } from '#types/models';

import { decideSync } from './decide';
import type {
  BudgetRow,
  HeldReason,
  LedgerPlan,
  PlannedTransaction,
  SyncDecision,
} from './models';

export type LedgerSyncResult = {
  /** New rows written to the budget. */
  added: number;
  /** Bank-reported rows merged into a matching hand-entered row. */
  merged: number;
  updated: number;
  removed: number;
  held: Array<{ canonicalId: string; id: string | null; reason: HeldReason }>;
  /** Transactions the plan holds back (unmapped, before the start date...). */
  excluded: number;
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
  ];
  const ids = [
    ...plan.upserts.map(u => u.actualTransactionId),
    ...plan.deletions.map(d => d.actualTransactionId),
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

// New rows go through Actual's import path, so the user's rules run and a
// matching hand-entered row is merged instead of duplicated.
async function addRows(adds: SyncDecision['adds']) {
  const byAccount = new Map<string, PlannedTransaction[]>();
  for (const { transaction } of adds) {
    const list = byAccount.get(transaction.account) ?? [];
    list.push(transaction);
    byAccount.set(transaction.account, list);
  }
  let added = 0;
  let merged = 0;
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
    added += result.added.length;
    merged += result.updated.length;
  }
  return { added, merged };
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
  if (updated.length > 0 || deleted.length > 0) {
    await batchUpdateTransactions({ updated, deleted });
  }
}

/**
 * Apply a ledger plan to the open budget, then report what was written.
 *
 * Writes come first and the acknowledgement second, so an interruption at
 * any point leaves rows that the next run finds by import ID and only
 * acknowledges: never a duplicate, never a lost row.
 */
// The server accepts at most 10,000 entries per acknowledgement.
const ACKNOWLEDGEMENT_BATCH = 1000;

export async function applyLedgerPlan(
  plan: LedgerPlan,
  acknowledge: (acknowledgement: LedgerAcknowledgement) => Promise<void>,
  { acknowledgementBatch = ACKNOWLEDGEMENT_BATCH } = {},
): Promise<LedgerSyncResult> {
  // Pass 1: add what the budget does not have.
  const first = decideSync(plan, await readBudgetRows(plan));
  const { added, merged } = await addRows(first.adds);

  // Pass 2: with every row in place (and merged rows now carrying their
  // import IDs), bring each to the bank's version and collect the
  // acknowledgements, added rows included.
  const second = decideSync(plan, await readBudgetRows(plan));
  await writeChanges(second);

  // In batches, so a first sync of a long history stays under the server's
  // limit. Each batch is recorded on its own; a failure part way leaves the
  // rest for the next run, which finds the rows by import ID.
  const transactions = second.acknowledgements.map(({ canonicalId, id }) => ({
    canonicalId,
    actualTransactionId: id,
  }));
  const removals = second.acknowledgedDeletions;
  for (
    let start = 0;
    start < transactions.length + removals.length;
    start += acknowledgementBatch
  ) {
    const end = start + acknowledgementBatch;
    await acknowledge({
      transactions: transactions.slice(start, end),
      removals: removals.slice(
        Math.max(0, start - transactions.length),
        Math.max(0, end - transactions.length),
      ),
    });
  }

  return {
    added,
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
  };
}
