import type { LedgerPlan, PlannedTransaction } from '#types/models';

import type { BankFieldChanges, BudgetRow, SyncDecision } from './models';

// Fields the bank owns. Category, payee, notes and account belong to the user
// and are never compared or changed here.
function bankChanges(
  existing: BudgetRow,
  planned: PlannedTransaction,
): BankFieldChanges {
  const changes: BankFieldChanges = {};
  if (existing.amount !== planned.amount) changes.amount = planned.amount;
  if (existing.date !== planned.date) changes.date = planned.date;
  if (existing.pending !== planned.pending) {
    changes.pending = planned.pending;
    // Posting clears the row. Otherwise the cleared flag is the user's: a row
    // that turns pending, such as a hand-entered one merged with a pending
    // charge, keeps whatever the user set.
    if (!planned.pending && !existing.cleared) changes.cleared = true;
  }
  return changes;
}

// The row an import ID belongs to. The ID is unique to one canonical
// transaction, so the row is found in whatever account the user moved it to.
// A live row wins over a deleted one; two live rows are ambiguous.
function findByImportedId(
  rows: readonly BudgetRow[],
  importedId: string,
): BudgetRow | 'ambiguous' | undefined {
  const matches = rows.filter(r => r.imported_id === importedId);
  const live = matches.filter(r => !r.tombstone);
  if (live.length > 1) return 'ambiguous';
  return live[0] ?? matches[0];
}

/**
 * Compare the server's ledger plan with what the budget holds and decide
 * what to write. Pure: no storage or network, so a rerun after any
 * interruption reaches the same budget.
 *
 * `rows` must include every budget row, deleted ones too, whose ID or import
 * ID appears in the plan. `openAccounts` holds the IDs of the budget's open
 * accounts; a new row is only written to one of them.
 */
export function decideSync(
  plan: LedgerPlan,
  rows: readonly BudgetRow[],
  openAccounts: ReadonlySet<string>,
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
    const existing = findByImportedId(rows, transaction.imported_id);

    if (existing === 'ambiguous') {
      decision.held.push({ canonicalId, id: null, reason: 'duplicate-rows' });
      continue;
    }
    if (!existing) {
      if (actualTransactionId) {
        // Written by another device that this budget has not synced with.
        // Adding it here would create a duplicate.
        decision.held.push({
          canonicalId,
          id: actualTransactionId,
          reason: 'missing-row',
        });
      } else if (!openAccounts.has(transaction.account)) {
        // The user closed or deleted the mapped account after mapping it.
        decision.held.push({
          canonicalId,
          id: null,
          reason: 'account-unavailable',
        });
      } else {
        decision.adds.push({ canonicalId, transaction });
      }
      continue;
    }
    if (actualTransactionId && actualTransactionId !== existing.id) {
      decision.held.push({
        canonicalId,
        id: existing.id,
        reason: 'mapping-conflict',
      });
      continue;
    }

    if (!actualTransactionId) {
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
    } else if (existing.is_parent && changes.amount !== undefined) {
      // The children's amounts must add up to the parent's; only the user
      // can redistribute them.
      decision.held.push({ canonicalId, id: existing.id, reason: 'split' });
    } else {
      decision.updates.push({
        canonicalId,
        id: existing.id,
        changes,
        isParent: existing.is_parent,
      });
    }
  }

  for (const {
    canonicalId,
    actualTransactionId,
    importedId,
    removalAcknowledged,
  } of plan.deletions) {
    const existing = actualTransactionId
      ? rows.find(r => r.id === actualTransactionId)
      : findByImportedId(rows, importedId);

    if (removalAcknowledged) {
      // Already done once. Only a row that reached this budget since, such as
      // one synced late from another device, is left to delete.
      if (existing === 'ambiguous') {
        decision.held.push({ canonicalId, id: null, reason: 'duplicate-rows' });
      } else if (existing && !existing.tombstone) {
        if (existing.reconciled) {
          decision.held.push({
            canonicalId,
            id: existing.id,
            reason: 'locked',
          });
        } else {
          decision.deletes.push({ canonicalId, id: existing.id });
        }
      }
      continue;
    }

    if (existing === 'ambiguous') {
      decision.held.push({ canonicalId, id: null, reason: 'duplicate-rows' });
    } else if (!existing && actualTransactionId) {
      // Written by another device that this budget has not synced with.
      // Acknowledging now would leave that row in place once it arrives.
      decision.held.push({
        canonicalId,
        id: actualTransactionId,
        reason: 'missing-row',
      });
    } else if (!existing || existing.tombstone) {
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
