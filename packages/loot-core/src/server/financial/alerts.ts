// The inbox's calls to the sync server's /alerts routes (W10). Alerts belong
// to the signed-in person's financial profile, not to this budget; the
// session still names the budget, as for bank connections.
import { del, getJSON, patch, post } from '#server/post';
import type {
  AlertChannel,
  AlertChannelSecret,
  AlertChannelTest,
  AlertInbox,
  AlertSettings,
  AlertSettingsChange,
  BillAlertReport,
  BudgetAlertReport,
  HeldAlertReport,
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

/** Tells the server which budgets are close or over; it decides what is new. */
export async function sendBudgetAlertReport(report: BudgetAlertReport) {
  return alerts<{ raised: number }>((url, headers) =>
    post(`${url}/budget`, report, headers),
  );
}

/** Tells the server which bills need the person; it decides what is new. */
export async function sendBillAlertReport(report: BillAlertReport) {
  return alerts<{ raised: number }>((url, headers) =>
    post(`${url}/bills`, report, headers),
  );
}

/** Tells the server what bank sync holds back; it decides what is new. */
export async function sendHeldAlertReport(report: HeldAlertReport) {
  return alerts<{ raised: number }>((url, headers) =>
    post(`${url}/held`, report, headers),
  );
}

/** This person's phones in the profile; never their keys. */
export async function getAlertChannels() {
  return alerts<AlertChannel[]>((url, headers) =>
    getJSON(`${url}/channels`, headers),
  );
}

/**
 * Adds a Bark phone from its push URL or device key. The answer holds the
 * AES key, once; nothing is sent until a test push gets through.
 */
export async function addAlertChannel({
  target,
  label,
  appUrl,
}: {
  target: string;
  label: string;
  appUrl: string;
}) {
  return alerts<{ channel: AlertChannel; secret: AlertChannelSecret }>(
    (url, headers) =>
      post(
        `${url}/channels`,
        { target, label, appUrl: openingUrl(appUrl, url) },
        headers,
      ),
  );
}

/**
 * Where a tap on a push opens Big Money. The Mac and iPhone apps live at an
 * address of their own (`app://`, `capacitor://`) that a phone cannot open,
 * so a push from them opens the server, which serves the web app.
 */
function openingUrl(appUrl: string, alertsUrl: string): string {
  return /^https?:\/\//.test(appUrl)
    ? appUrl
    : alertsUrl.replace(/\/alerts\/?$/, '');
}

/** A new AES key; the old one stops working until a test push succeeds. */
export async function replaceAlertChannelKey({ id }: { id: string }) {
  return alerts<AlertChannelSecret>((url, headers) =>
    post(`${url}/channels/${encodeURIComponent(id)}/key`, {}, headers),
  );
}

/** Sends one test push now; one that arrives turns the phone on. */
export async function testAlertChannel({ id }: { id: string }) {
  return alerts<AlertChannelTest>((url, headers) =>
    post(`${url}/channels/${encodeURIComponent(id)}/test`, {}, headers),
  );
}

export async function removeAlertChannel({ id }: { id: string }) {
  return alerts<{ removed: boolean }>((url, headers) =>
    del(`${url}/channels/${encodeURIComponent(id)}`, {}, headers),
  );
}
