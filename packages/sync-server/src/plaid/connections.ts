// Plaid Items as the app's connection list: who the institution is and how
// healthy the connection is. Returns only what the Connections screen shows;
// the Item's stored metadata (provider error text included) stays here.
import { connectionHealth } from '#connectors/health';
import type { ConnectionHealth } from '#connectors/health';
import type { ConnectorAction } from '#connectors/models';
import {
  actionMessages,
  REFRESH_EVERY_MS,
  REFRESH_JOB,
  refreshKey,
} from '#connectors/refresh';
import type { Jobs, JobState, JobStatus } from '#jobs/index';

import { backfillStatus } from './backfill';

export type ConnectionView = {
  provider: 'plaid';
  connectionId: string;
  institution: { id: string | null; name: string | null };
  /** How often the server refreshes it; null without background jobs. */
  refreshEveryMs: number | null;
  health: ConnectionHealth;
  /** Investment activity history; null when the Item has no investments. */
  history: HistoryView | null;
  /**
   * `collected` when the Item brings investments; `can_add` when it has an
   * investment account they could be added for; null otherwise.
   */
  investments: 'collected' | 'can_add' | null;
};

export type HistoryView = {
  /** The earliest date the stored activity covers; null before any read. */
  from: string | null;
  /** The latest date it covers; null before any read. */
  to: string | null;
  /** How far back history goes: the two years Plaid keeps. */
  target: string;
  state: 'incomplete' | 'loading' | 'complete' | 'failed';
  /** Why a `failed` load stopped: a connector action, never provider text. */
  reason: ConnectorAction | null;
};

const actionKeys = new Set<string>(Object.keys(actionMessages));
function isAction(value: string | null): value is ConnectorAction {
  return value !== null && actionKeys.has(value);
}

/** How far back an Item's activity reaches; null without investments. */
export type HistoryLookup = (
  itemId: string,
) => { from: string | null; to: string | null; target: string } | null;

/** Exported for its test: how far history reaches, and why a load stopped. */
export function historyView(
  reach: { from: string | null; to: string | null; target: string } | null,
  job: { state: JobState | null; reason: string | null } | null,
): HistoryView | null {
  if (!reach) return null;
  let state: HistoryView['state'];
  if (job?.state === 'queued' || job?.state === 'running') {
    state = 'loading';
  } else if (reach.from !== null && reach.from <= reach.target) {
    state = 'complete';
  } else if (job?.state === 'failed' || job?.state === 'dead') {
    state = 'failed';
  } else {
    state = 'incomplete';
  }
  let reason: ConnectorAction | null = null;
  if (state === 'failed' && job) {
    // Retries that ran out mean the provider kept failing, as for a refresh.
    reason = isAction(job.reason)
      ? job.reason
      : job.state === 'dead'
        ? 'wait'
        : null;
  }
  return { ...reach, state, reason };
}

type StoredItem = { id: string; status: string; metadata: unknown };

// Without background jobs nothing has refreshed through them.
const noJobs: JobStatus = {
  state: null,
  lastSuccessAt: null,
  lastFailureAt: null,
  lastError: null,
  nextRunAt: null,
};

function text(source: unknown, field: string): string | null {
  if (typeof source !== 'object' || source === null || !(field in source)) {
    return null;
  }
  const value: unknown = Reflect.get(source, field);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

// Plaid warns seven days before a consent expires (PENDING_EXPIRATION /
// PENDING_DISCONNECT); the Item's own expiry time says the same without a
// webhook, which this server may not receive.
const EXPIRY_WARNING_MS = 7 * 86_400_000;
// Missing two scheduled refreshes in a row is no longer "ok".
const STALE_AFTER_MS = 2 * REFRESH_EVERY_MS;

function providerAction(item: StoredItem, now: number): ConnectorAction | null {
  if (item.status === 'attention_required') return 'reauthorize';
  const expires = Date.parse(
    text(item.metadata, 'consent_expiration_time') ?? '',
  );
  if (!Number.isNaN(expires)) {
    if (expires <= now) return 'reauthorize';
    if (expires - now <= EXPIRY_WARNING_MS) return 'reauthorize_soon';
  }
  if (item.status === 'expiring') return 'reauthorize_soon';
  return null;
}

export function plaidConnections(
  items: StoredItem[],
  jobs: Jobs | null,
  profileId: string,
  history: HistoryLookup = () => null,
  investments: (itemId: string) => ConnectionView['investments'] = () => null,
  now = Date.now(),
): ConnectionView[] {
  return items.map(item => {
    const payload = { provider: 'plaid', connectionId: item.id };
    const job = jobs
      ? jobs.status(
          { kind: 'profile', id: profileId },
          REFRESH_JOB,
          refreshKey(payload),
        )
      : noJobs;
    const load = jobs ? backfillStatus(jobs, profileId, item.id) : null;
    // A history load that found the login expired or the Item gone, after
    // the refresh's last success, is what the row must ask for. Once a
    // refresh works again, that advice is out of date.
    const signIn =
      load &&
      (load.state === 'failed' || load.state === 'dead') &&
      (load.reason === 'reauthorize' || load.reason === 'reconnect') &&
      load.failedAt !== null
        ? job.lastSuccessAt === null || load.failedAt > job.lastSuccessAt
          ? load.reason
          : 'stale'
        : null;
    return {
      provider: 'plaid',
      connectionId: item.id,
      institution: {
        id: text(item.metadata, 'institution_id'),
        name: text(item.metadata, 'institution_name'),
      },
      refreshEveryMs: jobs ? REFRESH_EVERY_MS : null,
      // A webhook or the consent expiry says the login stopped working, or
      // will soon.
      health: connectionHealth(
        job,
        (signIn !== 'stale' && signIn) || providerAction(item, now),
        {
          now,
          staleAfterMs: STALE_AFTER_MS,
        },
      ),
      history: historyView(
        history(item.id),
        load && {
          state: load.state,
          reason: signIn === 'stale' ? null : load.reason,
        },
      ),
      investments: investments(item.id),
    };
  });
}

/**
 * What a read-only key may learn of a connection: who it is with and how
 * fresh it is. Not what went wrong, nor anything that could change it.
 */
export function connectionFreshness({
  provider,
  connectionId,
  institution,
  health,
}: ConnectionView) {
  return {
    provider,
    connectionId,
    institution: { name: institution.name },
    health: { state: health.state, lastSuccessAt: health.lastSuccessAt },
  };
}
