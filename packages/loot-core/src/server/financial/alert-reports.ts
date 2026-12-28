// What the app works out for the server's alerts, because only it can read the
// budget (W10.4, docs/big-money/ALERTS.md): read, compared with what was sent
// last, and sent.
import type { ProfileAlertSettings } from '#types/models';

import { getAlertSettings } from './alerts';
import { session } from './session';
import type { FinancialResult } from './session';

/** The same report is not sent twice within this time. */
const REPEAT_AFTER_MS = 60 * 60_000;

/**
 * A handler that sends a report when it changed. It does nothing for a budget
 * no server has, or while `read` has nothing to report.
 */
export function createAlertReporter<Report>({
  read,
  send,
}: {
  /** Null with these alerts off, or when it cannot be told now. */
  read: (settings: ProfileAlertSettings) => Promise<Report | null>;
  send: (report: Report) => Promise<FinancialResult<unknown>>;
}): () => Promise<{ sent: boolean }> {
  let last: { budget: string; report: string; at: number } | null = null;

  return async function report() {
    const current = await session();
    if ('error' in current) return { sent: false };
    const settings = await getAlertSettings();
    if ('error' in settings) return { sent: false };

    const budget = current.headers['X-Actual-File-Id'];
    const found = await read(settings.data.profile);
    if (found === null) {
      last = null;
      return { sent: false };
    }
    const text = JSON.stringify(found);
    if (
      last?.budget === budget &&
      last.report === text &&
      Date.now() - last.at < REPEAT_AFTER_MS
    ) {
      return { sent: false };
    }
    // The budget was changed for another one meanwhile: its names and figures
    // are not this one's.
    const now = await session();
    if ('error' in now || now.headers['X-Actual-File-Id'] !== budget) {
      return { sent: false };
    }
    const result = await send(found);
    if ('error' in result) return { sent: false };
    last = { budget, report: text, at: Date.now() };
    return { sent: true };
  };
}
