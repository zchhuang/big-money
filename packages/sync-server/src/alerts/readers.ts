// Gathers what event sources judge, from other modules' own read functions
// (never their tables) and this profile's alert store. Impure: the sources
// themselves stay pure.
import type { FinancialTransaction } from '#financial/models';
import { LIVE_TRANSFER_STATUSES } from '#financial/transfers/models';
import type { TransferMatch } from '#financial/transfers/models';

import type { EventReport } from './models';
import type { AlertService } from './service';
import { connectionKey } from './sources/connection-attention';
import type { ConnectionFacts } from './sources/connection-attention';
import { largeTransactions } from './sources/transaction-large';

/** The financial reads `transaction.large` needs, for one profile. */
export type FinancialReads = {
  transactionsFirstSeenSince: (
    since: string,
  ) => { value: FinancialTransaction; firstSeenAt: string }[];
  transactionsById: (ids: readonly string[]) => FinancialTransaction[];
  connectionsWithTransactions: () => {
    provider: string;
    connectionId: string;
  }[];
  accounts: () => { id: string; name: string; type: string }[];
  transferMatches: () => TransferMatch[];
};

/**
 * How far before the last evaluation to look again: a batch's rows are
 * stamped as they are written and become visible when it commits.
 * Raising is idempotent, so looking twice is harmless.
 */
export const ARRIVAL_OVERLAP_MS = 10 * 60_000;

/**
 * A connection that has delivered nothing is taken as having finished its
 * initial import this long after it was linked (an account with no
 * activity). Until then, a first refresh that found nothing (the bank is
 * still preparing the import) does not start its cutoff.
 */
export const READY_WITHOUT_TRANSACTIONS_MS = 7 * 86_400_000;

/**
 * Whether a connection has finished its initial import: one refresh
 * worked, and it delivered transactions or was linked a week ago.
 */
export function isImportDone(
  connection: ConnectionFacts,
  delivered: ReadonlySet<string>,
  linkedAt: string | undefined,
  evaluatedAt: number,
) {
  if (connection.health.lastSuccessAt === null) return false;
  const subject = connectionKey(connection.provider, connection.connectionId);
  if (delivered.has(subject)) return true;
  const linked = Date.parse(linkedAt ?? '');
  return (
    !Number.isNaN(linked) &&
    linked <= evaluatedAt - READY_WITHOUT_TRANSACTIONS_MS
  );
}

export function readLargeTransactions({
  financial,
  alerts,
  connections,
  linkedAt,
  evaluatedAt,
}: {
  financial: FinancialReads;
  alerts: Pick<
    AlertService,
    'openKeys' | 'marks' | 'lastEvaluatedAt' | 'eventsSince'
  >;
  connections: ConnectionFacts[];
  /** When each connection (by `connectionKey`) was linked, ISO. */
  linkedAt: ReadonlyMap<string, string>;
  evaluatedAt: number;
}): EventReport<'transaction.large'> {
  const type = 'transaction.large';
  const open = alerts.openKeys(type);
  const last = alerts.lastEvaluatedAt(type);
  // Before the first evaluation nothing can be new: no connection has a
  // mark yet.
  const sinceMs =
    (last !== null && last <= evaluatedAt ? last : evaluatedAt) -
    ARRIVAL_OVERLAP_MS;
  const since = new Date(sinceMs).toISOString();
  const arrived = financial.transactionsFirstSeenSince(since);
  const ids = open.flatMap(key =>
    key.startsWith('txn:') ? [key.slice('txn:'.length)] : [],
  );
  const needed = arrived.length > 0 || open.length > 0;
  const marks = alerts.marks(type);
  // Only a connection not yet marked needs the check.
  const delivered = connections.some(
    c => !marks.has(connectionKey(c.provider, c.connectionId)),
  )
    ? new Set(
        financial
          .connectionsWithTransactions()
          .map(c => connectionKey(c.provider, c.connectionId)),
      )
    : new Set<string>();
  const covered = new Set(
    alerts
      .eventsSince(type, sinceMs)
      .flatMap(event =>
        event.payload.kind === 'batch' ? event.payload.transactionIds : [],
      ),
  );
  return largeTransactions({
    evaluatedAt,
    connections: connections.map(c => ({
      provider: c.provider,
      connectionId: c.connectionId,
      institutionName: c.institution.name,
      // Its initial import is in, and is history.
      isReady: isImportDone(
        c,
        delivered,
        linkedAt.get(connectionKey(c.provider, c.connectionId)),
        evaluatedAt,
      ),
    })),
    marks,
    arrived,
    open,
    covered,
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
