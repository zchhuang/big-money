// The inbox's calls to the sync server's /alerts routes (W10). Alerts belong
// to the signed-in person's financial profile, not to this budget; the
// session still names the budget, as for bank connections.
import { getJSON, patch, post } from '#server/post';
import type {
  AlertInbox,
  AlertSettings,
  AlertSettingsChange,
} from '#types/models';

import { session, settle } from './session';
import type { FinancialResult } from './session';

async function alerts<T>(
  send: (url: string, headers: Record<string, string>) => Promise<T>,
): Promise<FinancialResult<T>> {
  const current = await session();
  if ('error' in current) return current;
  return settle<T>(() => send(current.server.ALERTS_SERVER, current.headers));
}

export async function getAlerts() {
  return alerts<AlertInbox>((url, headers) => getJSON(url, headers));
}

/** Marks the alerts read for this person; another profile's are ignored. */
export async function markAlertsRead({ ids }: { ids: string[] }) {
  return alerts<{ updated: number }>((url, headers) =>
    post(`${url}/read`, { ids }, headers),
  );
}

/** Hides the alerts from this person until what they say changes. */
export async function dismissAlerts({ ids }: { ids: string[] }) {
  return alerts<{ updated: number }>((url, headers) =>
    post(`${url}/dismiss`, { ids }, headers),
  );
}

/** What the profile is told, and how this person is reached. */
export async function getAlertSettings() {
  return alerts<AlertSettings>((url, headers) =>
    getJSON(`${url}/settings`, headers),
  );
}

/**
 * Changes the settings, all of it or none; what `change` leaves out stays.
 * A refusal comes back as its reason (`invalid-alert-threshold`, ...).
 */
export async function setAlertSettings(change: AlertSettingsChange) {
  return alerts<AlertSettings>((url, headers) =>
    patch(`${url}/settings`, change, headers),
  );
}
