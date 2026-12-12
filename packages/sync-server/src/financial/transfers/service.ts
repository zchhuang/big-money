import { randomUUID } from 'node:crypto';

import type {
  LedgerAcknowledgement,
  LedgerPlan,
  TransferDecision,
} from '@actual-app/core/types/models';

import type {
  FinancialAccount,
  StoredFinancialTransaction,
} from '#financial/models';
import type { FinancialRepository } from '#financial/repository';
import { identifier } from '#financial/validation';

import { detectTransfers } from './detect';
import { LIVE_TRANSFER_STATUSES } from './models';
import { transferPlan, transferReview } from './projection';
import type { TransferRepository } from './repository';

type TransferReport = NonNullable<LedgerAcknowledgement['transfers']>[number];

// Transfer matching for one financial profile. Runs inside the financial
// repository's transaction.
export function createTransferService(
  financial: FinancialRepository,
  transfers: TransferRepository,
) {
  return {
    // Brings the profile's matches up to date with its transactions; run
    // after every ingestion.
    detect(excluded: ReadonlySet<string> = new Set()) {
      const matches = transfers.matches();
      const current = new Map(matches.map(m => [m.id, m]));
      const { create, change } = detectTransfers(
        financial.transactions().map(record => record.value),
        new Map(financial.accounts().map(a => [a.id, a.name])),
        matches,
        undefined,
        excluded,
        new Set(
          financial
            .accounts()
            .filter(a => a.type === 'wallet')
            .map(a => a.id),
        ),
      );
      // Matches that stop being live go first, so a side they free can join
      // another match without two live matches holding it at once.
      const ordered = [
        ...change.filter(c => !LIVE_TRANSFER_STATUSES.includes(c.status)),
        ...change.filter(c => LIVE_TRANSFER_STATUSES.includes(c.status)),
      ];
      for (const { id, status, decidedBy, evidence } of ordered) {
        const before = current.get(id);
        if (!before) continue;
        transfers.update(
          id,
          status,
          decidedBy,
          evidence,
          before.status === status ? before.revision : before.revision + 1,
        );
      }
      for (const match of create) {
        transfers.insert({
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
      return transferPlan(
        plan,
        transfers.matches(),
        transfers.applied(fileId),
        entries,
        accounts,
      );
    },
    // What a budget did with its listed transfers. Both sides must be in
    // this budget. A report for an older revision is stale (the match
    // changed after the plan was read) and changes nothing; the next plan
    // lists the match as it is now.
    acknowledge(
      fileId: string,
      reports: readonly TransferReport[],
      requireInBudget: (transactionId: string) => void,
    ) {
      for (const { matchId, revision, outcome } of reports) {
        identifier(matchId);
        const match = transfers.match(matchId);
        // Gone with a side the bank removed for good (or never this
        // profile's): nothing to record, and the rest of the batch stands.
        if (!match) continue;
        requireInBudget(match.outTransactionId);
        requireInBudget(match.inTransactionId);
        if (match.revision !== revision) continue;
        const isLinked = match.status === 'linked';
        const reportedAt = new Date().toISOString();
        if (outcome === 'linked' && isLinked) {
          transfers.setApplied(fileId, {
            matchId,
            state: 'linked',
            revision,
            reportedAt,
          });
        } else if (outcome === 'unlinked') {
          // Also for a linked match: the budget undid a link the user took
          // back ("Link anyway", then Undo) and holds it for review, so no
          // device of it holds the link at this revision.
          transfers.setApplied(fileId, {
            matchId,
            state: 'unlinked',
            revision,
            reportedAt,
          });
        } else if (outcome === 'unlinked-by-user' && isLinked) {
          // The user undid the link in the budget: never link it again.
          transfers.update(
            matchId,
            'rejected',
            'user',
            match.evidence,
            revision + 1,
          );
          transfers.setApplied(fileId, {
            matchId,
            state: 'unlinked',
            revision: revision + 1,
            reportedAt,
          });
        }
      }
    },
    matches() {
      return transfers.matches();
    },
    /** Rows in a live (proposed or linked) transfer match. */
    liveRows(): Set<string> {
      return new Set(
        transfers
          .matches()
          .filter(m => LIVE_TRANSFER_STATUSES.includes(m.status))
          .flatMap(m => [m.outTransactionId, m.inTransactionId]),
      );
    },
    review(
      fileId: string,
      entries: readonly StoredFinancialTransaction[],
      accounts: ReadonlyMap<string, FinancialAccount>,
    ) {
      return transferReview(
        transfers.matches(),
        transfers.applied(fileId),
        entries,
        accounts,
      );
    },
    /**
     * The user's decision from the review queue, on the match at the revision
     * they saw. Both sides must be in their budget. Returns the match as it
     * now is.
     */
    decide(
      matchId: string,
      revision: number,
      decision: TransferDecision,
      requireInBudget: (transactionId: string) => void,
    ) {
      identifier(matchId);
      const match = transfers.match(matchId);
      if (!match) throw new Error('financial-transfer-not-found');
      requireInBudget(match.outTransactionId);
      requireInBudget(match.inTransactionId);
      if (match.revision !== revision) {
        throw new Error('financial-transfer-changed');
      }
      const live = LIVE_TRANSFER_STATUSES.includes(match.status);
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
        throw new Error('financial-transfer-decision-not-allowed');
      }
      // Any change of status or decider is a new revision: a device still
      // showing the old one cannot decide again on top of it.
      const next =
        status === match.status &&
        decidedBy === match.decidedBy &&
        decision.kind !== 'restore'
          ? match.revision
          : match.revision + 1;
      try {
        transfers.update(matchId, status, decidedBy, match.evidence, next);
      } catch (error) {
        // Restoring a pair whose row has since joined another live match.
        if (String(error).includes('UNIQUE')) {
          throw new Error('financial-transfer-conflict');
        }
        throw error;
      }
      return transfers.match(matchId);
    },
  };
}
