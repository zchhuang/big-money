// Gathers what event sources judge, from other modules' own read functions
// (never their tables) and this profile's alert store. Impure: the sources
// themselves stay pure.
import type { FinancialTransaction } from '#financial/models';
import { LIVE_TRANSFER_STATUSES } from '#financial/transfers/models';
import type { TransferMatch } from '#financial/transfers/models';

import type { EventReport } from './models';
import type { AlertService } from './service';
import type { ConnectionFacts } from './sources/connection-attention';
import { largeTransactions } from './sources/transaction-large';

/** The financial reads `transaction.large` needs, for one profile. */
export type FinancialReads = {
  transactionsFirstSeenSince: (
    since: string,
  ) => { value: FinancialTransaction; firstSeenAt: string }[];
  transactionsById: (ids: readonly string[]) => FinancialTransaction[];
  accounts: () => { id: string; name: string; type: string }[];
  transferMatches: () => TransferMatch[];
};

/**
 * How far before the last evaluation to look again: a batch's rows are
 * stamped as they are written and become visible when it commits.
 * Raising is idempotent, so looking twice is harmless.
 */
export const ARRIVAL_OVERLAP_MS = 10 * 60_000;

export function readLargeTransactions({
  financial,
  alerts,
  connections,
  evaluatedAt,
}: {
  financial: FinancialReads;
  alerts: Pick<AlertService, 'openKeys' | 'marks' | 'lastEvaluatedAt'>;
  connections: ConnectionFacts[];
  evaluatedAt: number;
}): EventReport<'transaction.large'> {
  const type = 'transaction.large';
  const open = alerts.openKeys(type);
  const last = alerts.lastEvaluatedAt(type);
  // Before the first evaluation nothing can be new: no connection has a
  // mark yet.
  const since = new Date(
    (last !== null && last <= evaluatedAt ? last : evaluatedAt) -
      ARRIVAL_OVERLAP_MS,
  ).toISOString();
  const arrived = financial.transactionsFirstSeenSince(since);
  const ids = open.flatMap(key =>
    key.startsWith('txn:') ? [key.slice('txn:'.length)] : [],
  );
  const needed = arrived.length > 0 || open.length > 0;
  return largeTransactions({
    connections: connections.map(c => ({
      provider: c.provider,
      connectionId: c.connectionId,
      // Collected once: its initial import is in, and is history.
      isReady: c.health.lastSuccessAt !== null,
    })),
    marks: alerts.marks(type),
    arrived,
    open,
    current: new Map(
      financial.transactionsById(ids).map(value => [value.id, value]),
    ),
    liveTransfers: needed
      ? new Set(
          financial
            .transferMatches()
            .filter(m => LIVE_TRANSFER_STATUSES.includes(m.status))
            .flatMap(m => [m.outTransactionId, m.inTransactionId]),
        )
      : new Set(),
    accounts: needed
      ? new Map(
          financial
            .accounts()
            .map(a => [a.id, { name: a.name, type: a.type }] as const),
        )
      : new Map(),
  });
}
