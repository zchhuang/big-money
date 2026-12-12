import type Database from 'better-sqlite3';

import type { Vault } from '#financial/models';
import { financialContext } from '#financial/repository';

import type {
  TransferDecider,
  TransferEvidence,
  TransferMatch,
  TransferStatus,
} from './models';

type MatchRow = {
  id: string;
  out_transaction_id: string;
  in_transaction_id: string;
  status: TransferStatus;
  decided_by: TransferDecider;
  revision: number;
  payload: string;
};
export type TransferApplied = {
  matchId: string;
  state: 'linked' | 'unlinked';
  revision: number;
  /** When the budget reported it (ISO 8601). */
  reportedAt: string;
};

// SQL, encryption and profile scoping for transfer matches. The transfer
// service owns every decision; callers run it inside the financial
// repository's transaction.
export function createTransferRepository(
  db: Database.Database,
  vault: Vault,
  profileId: string,
) {
  function seal(evidence: TransferEvidence, id: string) {
    return vault.seal(evidence, financialContext(profileId, 'transfer', id));
  }
  function value(row: MatchRow): TransferMatch {
    return {
      id: row.id,
      outTransactionId: row.out_transaction_id,
      inTransactionId: row.in_transaction_id,
      status: row.status,
      decidedBy: row.decided_by,
      revision: row.revision,
      // Only this repository writes these authenticated, encrypted records.
      evidence: vault.open(
        row.payload,
        financialContext(profileId, 'transfer', row.id),
      ) as TransferEvidence,
    };
  }
  return {
    matches(): TransferMatch[] {
      return db
        .prepare<[string], MatchRow>(
          'SELECT id,out_transaction_id,in_transaction_id,status,decided_by,revision,payload FROM financial_transfer_matches WHERE profile_id=? ORDER BY id',
        )
        .all(profileId)
        .map(value);
    },
    match(id: string): TransferMatch | undefined {
      const row = db
        .prepare<[string, string], MatchRow>(
          'SELECT id,out_transaction_id,in_transaction_id,status,decided_by,revision,payload FROM financial_transfer_matches WHERE profile_id=? AND id=?',
        )
        .get(profileId, id);
      return row && value(row);
    },
    insert(match: TransferMatch) {
      db.prepare(
        'INSERT INTO financial_transfer_matches(profile_id,id,out_transaction_id,in_transaction_id,status,decided_by,revision,payload) VALUES (?,?,?,?,?,?,?,?)',
      ).run(
        profileId,
        match.id,
        match.outTransactionId,
        match.inTransactionId,
        match.status,
        match.decidedBy,
        match.revision,
        seal(match.evidence, match.id),
      );
    },
    update(
      id: string,
      status: TransferStatus,
      decidedBy: TransferDecider,
      evidence: TransferEvidence,
      revision: number,
    ) {
      db.prepare(
        'UPDATE financial_transfer_matches SET status=?,decided_by=?,revision=?,payload=? WHERE profile_id=? AND id=?',
      ).run(status, decidedBy, revision, seal(evidence, id), profileId, id);
    },
    applied(fileId: string): Map<string, TransferApplied> {
      return new Map(
        db
          .prepare<
            [string, string],
            {
              match_id: string;
              state: TransferApplied['state'];
              revision: number;
              reported_at: string;
            }
          >(
            'SELECT match_id,state,revision,reported_at FROM financial_transfer_applied WHERE file_id=? AND profile_id=?',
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
    setApplied(fileId: string, applied: TransferApplied) {
      db.prepare(
        `INSERT INTO financial_transfer_applied(file_id,profile_id,match_id,state,revision,reported_at) VALUES (?,?,?,?,?,?)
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
export type TransferRepository = ReturnType<typeof createTransferRepository>;
