import type {
  BankFieldChanges,
  BudgetRow,
  LedgerPlan,
  PlannedTransaction,
  SyncDecision,
} from './models';

// Fields the bank owns. Category, payee and notes belong to the user and are
// never compared or changed here.
function bankChanges(
  existing: BudgetRow,
  planned: PlannedTransaction,
): BankFieldChanges {
  const changes: BankFieldChanges = {};
  if (existing.amount !== planned.amount) changes.amount = planned.amount;
  if (existing.date !== planned.date) changes.date = planned.date;
  if (existing.pending !== planned.pending) {
    changes.pending = planned.pending;
    // Posting clears the row. A posted row the user marked uncleared is left
    // as the user set it.
    if (!planned.pending && !existing.cleared) changes.cleared = true;
  }
  return changes;
}

/**
 * Compare the server's ledger plan with what the budget holds and decide
 * what to write. Pure: no storage or network, so a rerun after any
 * interruption reaches the same budget.
 */
export function decideSync(
  plan: LedgerPlan,
  rows: readonly BudgetRow[],
): SyncDecision {
  const decision: SyncDecision = {
    adds: [],
    updates: [],
    deletes: [],
    acknowledgements: [],
    acknowledgedDeletions: [],
    held: [],
  };

  for (const {
    canonicalId,
    actualTransactionId,
    transaction,
  } of plan.upserts) {
    const matches = rows.filter(
      r =>
        r.imported_id === transaction.imported_id &&
        r.account === transaction.account,
    );
    const live = matches.filter(r => !r.tombstone);

    if (live.length > 1) {
      decision.held.push({ canonicalId, id: null, reason: 'duplicate-rows' });
      continue;
    }

    const existing = live[0] ?? matches[0];
    if (!existing) {
      if (actualTransactionId) {
        // Written by another device that this budget has not synced with.
        // Adding it here would create a duplicate.
        decision.held.push({
          canonicalId,
          id: actualTransactionId,
          reason: 'missing-row',
        });
      } else {
        decision.adds.push({ canonicalId, transaction });
      }
      continue;
    }

    if (actualTransactionId !== existing.id) {
      decision.acknowledgements.push({ canonicalId, id: existing.id });
    }

    if (existing.tombstone) {
      decision.held.push({
        canonicalId,
        id: existing.id,
        reason: 'deleted-by-user',
      });
      continue;
    }

    const changes = bankChanges(existing, transaction);
    if (Object.keys(changes).length === 0) continue;

    if (existing.reconciled) {
      decision.held.push({ canonicalId, id: existing.id, reason: 'locked' });
    } else {
      decision.updates.push({ canonicalId, id: existing.id, changes });
    }
  }

  for (const { canonicalId, actualTransactionId } of plan.deletions) {
    const existing = rows.find(r => r.id === actualTransactionId);
    if (!existing || existing.tombstone) {
      decision.acknowledgedDeletions.push(canonicalId);
    } else if (existing.reconciled) {
      decision.held.push({ canonicalId, id: existing.id, reason: 'locked' });
    } else {
      decision.deletes.push({ canonicalId, id: existing.id });
      decision.acknowledgedDeletions.push(canonicalId);
    }
  }

  return decision;
}
