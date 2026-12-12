import type Database from 'better-sqlite3';

import type { Vault } from '#financial/models';
import { financialContext } from '#financial/repository';

import type {
  RefundDecider,
  RefundEvidence,
  RefundMatch,
  RefundStatus,
} from './models';

type MatchRow = {
  id: string;
  kind: RefundMatch['kind'];
  purchase_transaction_id: string;
  inflow_transaction_id: string;
  status: RefundStatus;
  decided_by: RefundDecider;
  revision: number;
  payload: string;
};
export type RefundApplied = {
  matchId: string;
  state: 'applied' | 'unapplied';
  revision: number;
  /** When the budget reported it (ISO 8601). */
  reportedAt: string;
};

// SQL, encryption and profile scoping for refund matches. The refund
// service owns every decision; callers run it inside the financial
// repository's transaction.
export function createRefundRepository(
  db: Database.Database,
  vault: Vault,
  profileId: string,
) {
  function seal(evidence: RefundEvidence, id: string) {
    return vault.seal(evidence, financialContext(profileId, 'refund', id));
  }
  function value(row: MatchRow): RefundMatch {
    return {
      id: row.id,
      kind: row.kind,
      purchaseTransactionId: row.purchase_transaction_id,
      inflowTransactionId: row.inflow_transaction_id,
      status: row.status,
      decidedBy: row.decided_by,
      revision: row.revision,
      // Only this repository writes these authenticated, encrypted records.
      evidence: vault.open(
        row.payload,
        financialContext(profileId, 'refund', row.id),
      ) as RefundEvidence,
    };
  }
  return {
    matches(): RefundMatch[] {
      return db
        .prepare<[string], MatchRow>(
          'SELECT id,kind,purchase_transaction_id,inflow_transaction_id,status,decided_by,revision,payload FROM financial_refund_matches WHERE profile_id=? ORDER BY id',
        )
        .all(profileId)
        .map(value);
    },
    match(id: string): RefundMatch | undefined {
      const row = db
        .prepare<[string, string], MatchRow>(
          'SELECT id,kind,purchase_transaction_id,inflow_transaction_id,status,decided_by,revision,payload FROM financial_refund_matches WHERE profile_id=? AND id=?',
        )
        .get(profileId, id);
      return row && value(row);
    },
    insert(match: RefundMatch) {
      db.prepare(
        'INSERT INTO financial_refund_matches(profile_id,id,kind,purchase_transaction_id,inflow_transaction_id,status,decided_by,revision,payload) VALUES (?,?,?,?,?,?,?,?,?)',
      ).run(
        profileId,
        match.id,
        match.kind,
        match.purchaseTransactionId,
        match.inflowTransactionId,
        match.status,
        match.decidedBy,
        match.revision,
        seal(match.evidence, match.id),
      );
    },
    update(
      id: string,
      status: RefundStatus,
      decidedBy: RefundDecider,
      evidence: RefundEvidence,
      revision: number,
    ) {
      db.prepare(
        'UPDATE financial_refund_matches SET status=?,decided_by=?,revision=?,payload=? WHERE profile_id=? AND id=?',
      ).run(status, decidedBy, revision, seal(evidence, id), profileId, id);
    },
    applied(fileId: string): Map<string, RefundApplied> {
      return new Map(
        db
          .prepare<
            [string, string],
            {
              match_id: string;
              state: RefundApplied['state'];
              revision: number;
              reported_at: string;
            }
          >(
            'SELECT match_id,state,revision,reported_at FROM financial_refund_applied WHERE file_id=? AND profile_id=?',
          )
          .all(fileId, profileId)
          .map(row => [
            row.match_id,
            {
              matchId: row.match_id,
              state: row.state,
              revision: row.revision,
              reportedAt: row.reported_at,
            },
          ]),
      );
    },
    setApplied(fileId: string, applied: RefundApplied) {
      db.prepare(
        `INSERT INTO financial_refund_applied(file_id,profile_id,match_id,state,revision,reported_at) VALUES (?,?,?,?,?,?)
         ON CONFLICT(file_id,profile_id,match_id) DO UPDATE SET state=excluded.state,revision=excluded.revision,reported_at=excluded.reported_at`,
      ).run(
        fileId,
        profileId,
        applied.matchId,
        applied.state,
        applied.revision,
        applied.reportedAt,
      );
    },
  };
}
export type RefundRepository = ReturnType<typeof createRefundRepository>;
