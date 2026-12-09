// Plaid Items as the app's connection list: who the institution is and how
// healthy the connection is. Returns only what the Connections screen shows;
// the Item's stored metadata (provider error text included) stays here.
import { connectionHealth } from '#connectors/health';
import type { ConnectionHealth } from '#connectors/health';
import type { ConnectorAction } from '#connectors/models';
import { REFRESH_JOB, refreshKey } from '#connectors/refresh';
import type { Jobs, JobStatus } from '#jobs/index';

export type ConnectionView = {
  provider: 'plaid';
  connectionId: string;
  institution: { id: string | null; name: string | null };
  /** False when the server runs no background jobs: nothing refreshes. */
  autoRefresh: boolean;
  health: ConnectionHealth;
};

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

function providerAction(status: string): ConnectorAction | null {
  if (status === 'attention_required') return 'reauthorize';
  if (status === 'expiring') return 'reauthorize_soon';
  return null;
}

export function plaidConnections(
  items: StoredItem[],
  jobs: Jobs | null,
  profileId: string,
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
      autoRefresh: jobs !== null,
      // A webhook marks the Item when Plaid says the login stopped working,
      // or will soon.
      health: connectionHealth(job, providerAction(item.status)),
    };
  });
}
