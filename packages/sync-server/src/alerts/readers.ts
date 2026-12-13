// Gathers what sources judge, from other modules' own read functions
// (never their tables) and this profile's alert store. Impure: the sources
// themselves stay pure.
import type { FinancialTransaction, Money } from '#financial/models';
import { LIVE_TRANSFER_STATUSES } from '#financial/transfers/models';
import type { TransferMatch } from '#financial/transfers/models';

import type {
  EventReport,
  ProfileAlertSettings,
  SourceReport,
  SwitchableType,
} from './models';
import type { AlertService } from './service';
import { lowBalances } from './sources/balance-low';
import { channelAttention } from './sources/channel-attention';
import type { ChannelFacts } from './sources/channel-attention';
import {
  connectionAttention,
  connectionKey,
} from './sources/connection-attention';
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
  threshold,
  notBefore,
}: {
  financial: FinancialReads;
  alerts: Pick<
    AlertService,
    'marks' | 'lastEvaluatedAt' | 'eventsSince' | 'keyFor'
  >;
  connections: ConnectionFacts[];
  /** When each connection (by `connectionKey`) was linked, ISO. */
  linkedAt: ReadonlyMap<string, string>;
  evaluatedAt: number;
  /** The profile's threshold (settings); the default when left out. */
  threshold?: Money;
  /** When the type was last turned on (settings), if ever. */
  notBefore?: number | null;
}): EventReport<'transaction.large'> {
  const type = 'transaction.large';
  const last = alerts.lastEvaluatedAt(type);
  // Before the first evaluation nothing can be new: no connection has a
  // mark yet.
  const sinceMs =
    (last !== null && last <= evaluatedAt ? last : evaluatedAt) -
    ARRIVAL_OVERLAP_MS;
  const since = new Date(sinceMs).toISOString();
  const arrived = financial.transactionsFirstSeenSince(since);
  // Open alerts, and those opened in the window, by their sealed payloads:
  // a key says nothing about its transaction.
  const events = alerts.eventsSince(type, sinceMs);
  const open = events
    .filter(event => event.state === 'open')
    .map(event => ({
      key: event.key,
      transactionId:
        event.payload.kind === 'transaction'
          ? event.payload.transactionId
          : null,
    }));
  const known = new Set(
    events.flatMap(event =>
      event.payload.kind === 'transaction'
        ? [event.payload.transactionId]
        : event.payload.transactionIds,
    ),
  );
  const ids = open.flatMap(event =>
    event.transactionId === null ? [] : [event.transactionId],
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
  return largeTransactions({
    evaluatedAt,
    threshold,
    notBefore: notBefore ?? null,
    keyOf: key => alerts.keyFor(type, key),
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
    known,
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

/** What `balance.low` reads from the financial store. */
export type BalanceReads = {
  accounts: () => { id: string; name: string }[];
  balances: () => {
    accountId: string;
    current: Money;
    asOf: string;
  }[];
};

export function readLowBalances({
  financial,
  alerts,
  watched,
}: {
  financial: BalanceReads;
  alerts: Pick<AlertService, 'keyFor' | 'eventsSince'>;
  watched: readonly { accountId: string; threshold: Money }[];
}): SourceReport<'balance.low'> {
  // Only the open ones: nothing is opened after the end of time.
  const open = alerts
    .eventsSince('balance.low', Number.MAX_SAFE_INTEGER)
    .filter(alert => alert.state === 'open')
    .map(({ key, payload }) => ({ key, payload }));
  // The latest balance any source reported, per account.
  const balances = new Map<string, { current: Money; asOf: string }>();
  if (watched.length > 0) {
    for (const { accountId, current, asOf } of financial.balances()) {
      const known = balances.get(accountId);
      if (!known || Date.parse(asOf) > Date.parse(known.asOf)) {
        balances.set(accountId, { current, asOf });
      }
    }
  }
  return lowBalances({
    watched,
    accounts: new Map(
      watched.length > 0 || open.length > 0
        ? financial.accounts().map(a => [a.id, { name: a.name }] as const)
        : [],
    ),
    balances,
    keyOf: accountId => alerts.keyFor('balance.low', `account:${accountId}`),
    open,
  });
}

/**
 * Every report one evaluation applies for a profile. A type that is off is
 * not evaluated (plans/alerts.md decision 7); a connection that needs the
 * person always is.
 */
export function readProfileReports({
  financial,
  alerts,
  settings,
  connections,
  linkedAt,
  evaluatedAt,
  channels,
}: {
  financial: FinancialReads & BalanceReads;
  alerts: Pick<
    AlertService,
    'marks' | 'lastEvaluatedAt' | 'eventsSince' | 'keyFor'
  >;
  settings: {
    profile: () => ProfileAlertSettings;
    enabledAt: (type: SwitchableType) => number | null;
  };
  connections: ConnectionFacts[];
  linkedAt: ReadonlyMap<string, string>;
  evaluatedAt: number;
  /** The profile's phones, for their stopped-phone alerts (W10 M3). */
  channels?: readonly ChannelFacts[];
}): (SourceReport | EventReport)[] {
  const choices = settings.profile();
  const large = choices['transaction.large'];
  const low = choices['balance.low'];
  const reports: (SourceReport | EventReport)[] = [
    connectionAttention(connections),
  ];
  if (channels) reports.push(channelAttention(channels));
  if (large.enabled) {
    reports.push(
      readLargeTransactions({
        financial,
        alerts,
        connections,
        linkedAt,
        evaluatedAt,
        threshold: large.threshold,
        notBefore: settings.enabledAt('transaction.large'),
      }),
    );
  }
  if (low.enabled) {
    reports.push(readLowBalances({ financial, alerts, watched: low.accounts }));
  }
  return reports;
}
