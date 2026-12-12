// Plaid Items as the app's connection list: who the institution is and how
// healthy the connection is. Returns only what the Connections screen shows;
// the Item's stored metadata (provider error text included) stays here.
import { connectionHealth } from '#connectors/health';
import type { ConnectionHealth } from '#connectors/health';
import type { ConnectorAction } from '#connectors/models';
import { REFRESH_EVERY_MS, REFRESH_JOB, refreshKey } from '#connectors/refresh';
import type { Jobs, JobState, JobStatus } from '#jobs/index';

import { backfillState } from './backfill';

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
};

/** How far back an Item's activity reaches; null without investments. */
export type HistoryLookup = (
  itemId: string,
) => { from: string | null; to: string | null; target: string } | null;

function historyView(
  reach: { from: string | null; to: string | null; target: string } | null,
  job: JobState | null,
): HistoryView | null {
  if (!reach) return null;
  let state: HistoryView['state'];
  if (job === 'queued' || job === 'running') {
    state = 'loading';
  } else if (reach.from !== null && reach.from <= reach.target) {
    state = 'complete';
  } else if (job === 'failed' || job === 'dead') {
    state = 'failed';
  } else {
    state = 'incomplete';
  }
  return { ...reach, state };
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
      health: connectionHealth(job, providerAction(item, now), {
        now,
        staleAfterMs: STALE_AFTER_MS,
      }),
      history: historyView(
        history(item.id),
        jobs ? backfillState(jobs, profileId, item.id) : null,
      ),
      investments: investments(item.id),
    };
  });
}
