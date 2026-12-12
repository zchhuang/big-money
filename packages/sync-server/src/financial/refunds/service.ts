import { randomUUID } from 'node:crypto';

import type {
  LedgerAcknowledgement,
  LedgerPlan,
  RefundDecision,
  RefundUndoStep,
} from '@actual-app/core/types/models';

import type {
  FinancialAccount,
  FinancialTransaction,
  StoredFinancialTransaction,
} from '#financial/models';
import type { FinancialRepository } from '#financial/repository';
import { identifier } from '#financial/validation';

import { detectRefunds, sameParty, shareOf } from './detect';
import { LIVE_REFUND_STATUSES } from './models';
import type { RefundEvidence, RefundMatch, RefundSignal } from './models';
import { refundPlan, refundReview } from './projection';
import type { RefundRepository } from './repository';

type RefundReport = NonNullable<LedgerAcknowledgement['refunds']>[number];

/**
 * The steps that take a pick back, in the order they apply: the picked match
 * first (so the inflow is free again), then the matches it took the inflow
 * from, each restored as it was. `now` reads a match as it stands after the
 * pick; one that is gone or no longer rejected by the user is left as it is.
 * A pick that changed nothing has no steps.
 */
export function undoOfPick(
  picked: RefundMatch,
  previous: RefundMatch | null,
  replaced: readonly RefundMatch[],
  now: (id: string) => RefundMatch | undefined,
): RefundUndoStep[] {
  const steps: RefundUndoStep[] = [];
  const unchanged =
    previous !== null &&
    previous.status === picked.status &&
    previous.decidedBy === picked.decidedBy;
  if (!unchanged) {
    steps.push({
      matchId: picked.id,
      revision: picked.revision,
      decision: restoring(previous),
    });
  }
  for (const before of replaced) {
    const current = now(before.id);
    if (!current || current.status !== 'rejected') continue;
    if (current.decidedBy !== 'user') continue;
    steps.push({
      matchId: current.id,
      revision: current.revision,
      decision: restoring(before),
    });
  }
  return steps;
}

// What puts a match back as `before` was: a live match is restored with its
// status and decider; one the pick made, or one that was not live, is
// rejected.
function restoring(before: RefundMatch | null): RefundDecision {
  if (before && (before.status === 'proposed' || before.status === 'linked')) {
    return {
      kind: 'restore',
      status: before.status,
      decidedBy: before.decidedBy,
    };
  }
  return { kind: 'reject' };
}

function days(date: string) {
  return Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)),
  );
}

// Refund and repayment matching for one financial profile. Runs inside the
// financial repository's transaction.
export function createRefundService(
  financial: FinancialRepository,
  refunds: RefundRepository,
) {
  function transaction(id: string): FinancialTransaction {
    const record = financial.transactionRecord(id);
    if (!record) throw new Error('financial-transaction-not-found');
    return record.value;
  }
  // A purchase is never paid back by more than its amount: refuses linking
  // the inflow when the purchase's other links leave no room for it.
  function requireRoom(purchaseId: string, inflowId: string) {
    const linked = refunds
      .matches()
      .filter(
        m =>
          m.purchaseTransactionId === purchaseId &&
          m.inflowTransactionId !== inflowId &&
          m.status === 'linked',
      )
      .reduce(
        (sum, m) =>
          sum + BigInt(transaction(m.inflowTransactionId).amount.minor),
        0n,
      );
    const room = -BigInt(transaction(purchaseId).amount.minor) - linked;
    if (BigInt(transaction(inflowId).amount.minor) > room) {
      throw new Error('financial-refund-over-purchase');
    }
  }
  return {
    /** Rows a linked refund holds; transfer matching leaves them alone. */
    linkedRows(): Set<string> {
      return new Set(
        refunds
          .matches()
          .filter(m => m.status === 'linked')
          .flatMap(m => [m.purchaseTransactionId, m.inflowTransactionId]),
      );
    },
    // Brings the profile's matches up to date with its transactions; run
    // after every ingestion, after transfer matching. `excluded` are rows in
    // a live transfer match (decision 7).
    detect(excluded: ReadonlySet<string>) {
      const matches = refunds.matches();
      const current = new Map(matches.map(m => [m.id, m]));
      const { create, change } = detectRefunds(
        financial.transactions().map(record => record.value),
        matches,
        excluded,
      );
      // Matches that stop being live go first, so an inflow they free can
      // join another match without two live matches holding it at once.
      const ordered = [
        ...change.filter(c => !LIVE_REFUND_STATUSES.includes(c.status)),
        ...change.filter(c => LIVE_REFUND_STATUSES.includes(c.status)),
      ];
      for (const { id, status, decidedBy, evidence } of ordered) {
        const before = current.get(id);
        if (!before) continue;
        refunds.update(
          id,
          status,
          decidedBy,
          evidence,
          before.status === status && before.decidedBy === decidedBy
            ? before.revision
            : before.revision + 1,
        );
      }
      for (const match of create) {
        refunds.insert({
          id: randomUUID(),
          ...match,
          decidedBy: 'automatic',
          revision: 1,
        });
      }
    },
    plan(
      fileId: string,
      plan: Pick<LedgerPlan, 'upserts'>,
      entries: readonly StoredFinancialTransaction[],
      accounts: ReadonlyMap<string, FinancialAccount>,
    ) {
      return refundPlan(
        plan,
        refunds.matches(),
        refunds.applied(fileId),
        entries,
        accounts,
      );
    },
    // What a budget did with its listed refunds. Both rows must be in this
    // budget. A report for an older revision is stale and changes nothing.
    acknowledge(
      fileId: string,
      reports: readonly RefundReport[],
      requireInBudget: (transactionId: string) => void,
    ) {
      for (const { matchId, revision, outcome } of reports) {
        identifier(matchId);
        const match = refunds.match(matchId);
        if (!match) continue;
        requireInBudget(match.purchaseTransactionId);
        requireInBudget(match.inflowTransactionId);
        if (match.revision !== revision) continue;
        const reportedAt = new Date().toISOString();
        if (outcome === 'applied' && match.status === 'linked') {
          refunds.setApplied(fileId, {
            matchId,
            state: 'applied',
            revision,
            reportedAt,
          });
        } else if (outcome === 'unapplied') {
          refunds.setApplied(fileId, {
            matchId,
            state: 'unapplied',
            revision,
            reportedAt,
          });
        }
      }
    },
    matches() {
      return refunds.matches();
    },
    review(
      fileId: string,
      entries: readonly StoredFinancialTransaction[],
      accounts: ReadonlyMap<string, FinancialAccount>,
    ) {
      return refundReview(
        refunds.matches(),
        refunds.applied(fileId),
        entries,
        accounts,
      );
    },
    /**
     * The user's decision from the review queue, on the match at the revision
     * they saw. Both rows must be in their budget. Returns the match as it
     * now is.
     */
    decide(
      matchId: string,
      revision: number,
      decision: RefundDecision,
      requireInBudget: (transactionId: string) => void,
    ) {
      identifier(matchId);
      const match = refunds.match(matchId);
      if (!match) throw new Error('financial-refund-not-found');
      requireInBudget(match.purchaseTransactionId);
      requireInBudget(match.inflowTransactionId);
      if (match.revision !== revision) {
        throw new Error('financial-refund-changed');
      }
      const live = LIVE_REFUND_STATUSES.includes(match.status);
      let status;
      let decidedBy;
      if (decision.kind === 'link' && live) {
        status = 'linked' as const;
        decidedBy = 'user' as const;
      } else if (decision.kind === 'reject' && live) {
        status = 'rejected' as const;
        decidedBy = 'user' as const;
      } else if (decision.kind === 'restore' && match.decidedBy === 'user') {
        status = decision.status;
        decidedBy = decision.decidedBy;
      } else {
        throw new Error('financial-refund-decision-not-allowed');
      }
      if (status === 'linked') {
        requireRoom(match.purchaseTransactionId, match.inflowTransactionId);
      }
      const next =
        status === match.status &&
        decidedBy === match.decidedBy &&
        decision.kind !== 'restore'
          ? match.revision
          : match.revision + 1;
      try {
        refunds.update(matchId, status, decidedBy, match.evidence, next);
      } catch (error) {
        // Restoring a match whose inflow has since joined another live one.
        if (String(error).includes('UNIQUE')) {
          throw new Error('financial-refund-conflict');
        }
        throw error;
      }
      return refunds.match(matchId);
    },
    /**
     * "Pays back…": the user says this inflow pays back that purchase. Both
     * rows must be in their budget, settled, in one currency, the inflow no
     * more than what is left of the purchase, and neither in a live transfer.
     * A live match the inflow had with another purchase is rejected. Returns
     * the match, linked by the user, with what the pick changed for Undo:
     * the picked match as it was (`previous`, null when the pick made it)
     * and the matches it took the inflow from, as they were (`replaced`).
     */
    pick(
      purchaseId: string,
      inflowId: string,
      transferRows: ReadonlySet<string>,
      requireInBudget: (transactionId: string) => void,
    ) {
      identifier(purchaseId);
      identifier(inflowId);
      const purchase = transaction(purchaseId);
      const inflow = transaction(inflowId);
      requireInBudget(purchaseId);
      requireInBudget(inflowId);
      const settled = (t: FinancialTransaction) =>
        t.status === 'posted' && t.verification === 'verified';
      const share = shareOf(
        BigInt(inflow.amount.minor),
        BigInt(purchase.amount.minor),
      );
      if (
        purchaseId === inflowId ||
        !settled(purchase) ||
        !settled(inflow) ||
        purchase.amount.code !== inflow.amount.code ||
        purchase.amount.scale !== inflow.amount.scale ||
        share === null ||
        transferRows.has(purchaseId) ||
        transferRows.has(inflowId)
      ) {
        throw new Error('financial-refund-pick-not-allowed');
      }
      requireRoom(purchaseId, inflowId);
      const matches = refunds.matches();
      const replaced: RefundMatch[] = [];
      for (const other of matches) {
        if (
          other.inflowTransactionId === inflowId &&
          other.purchaseTransactionId !== purchaseId &&
          LIVE_REFUND_STATUSES.includes(other.status)
        ) {
          replaced.push(other);
          refunds.update(
            other.id,
            'rejected',
            'user',
            other.evidence,
            other.revision + 1,
          );
        }
      }
      const kind =
        inflow.counterparty &&
        purchase.counterparty &&
        sameParty(inflow.counterparty, purchase.counterparty)
          ? ('refund' as const)
          : ('reimbursement' as const);
      const signals: RefundSignal[] = [];
      if (kind === 'refund') signals.push('same-counterparty');
      if (inflow.refundHint) signals.push('refund-word');
      if (purchase.accountId === inflow.accountId) signals.push('same-account');
      const evidence: RefundEvidence = {
        amount: inflow.amount,
        purchaseAmount: purchase.amount,
        share,
        dateGapDays: (days(inflow.date) - days(purchase.date)) / 86_400_000,
        signals,
        unique: false,
      };
      const existing = matches.find(
        m =>
          m.purchaseTransactionId === purchaseId &&
          m.inflowTransactionId === inflowId,
      );
      if (existing) {
        if (existing.status === 'linked' && existing.decidedBy === 'user') {
          return { match: existing, previous: existing, replaced };
        }
        refunds.update(
          existing.id,
          'linked',
          'user',
          evidence,
          existing.revision + 1,
        );
        return {
          match: refunds.match(existing.id),
          previous: existing,
          replaced,
        };
      }
      const id = randomUUID();
      refunds.insert({
        id,
        kind,
        purchaseTransactionId: purchaseId,
        inflowTransactionId: inflowId,
        status: 'linked',
        decidedBy: 'user',
        evidence,
        revision: 1,
      });
      return { match: refunds.match(id), previous: null, replaced };
    },
  };
}
