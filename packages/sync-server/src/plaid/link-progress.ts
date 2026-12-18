// Where a bank sign-in stands, from Plaid's own record of its Link sessions:
// the last step, the screen it was on and any error, as Plaid's fixed codes.
// It is what tells a sign-in stuck at the bank's own page (OAuth) from one
// the person left or one Plaid refused. Never a name, a search or a message.
import type { LinkTokenGetSessionsResponse } from 'plaid/legacy';

import { log } from '#logging/logger';

export type LinkProgress = {
  sessions: number;
  finished: number;
  step?: string;
  view?: string;
  error_type?: string;
  error_code?: string;
  exit?: string;
};

function code(value: string | null | undefined) {
  return value ? value.toUpperCase() : undefined;
}

/** The latest step of the most recent Link session, and its error if any. */
export function linkProgress(
  sessions: LinkTokenGetSessionsResponse[],
): LinkProgress {
  const latest = sessions
    .flatMap(session => session.events ?? [])
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    .at(-1);
  const exit = sessions.filter(session => session.exit).at(-1)?.exit;
  return {
    sessions: sessions.length,
    finished: sessions.filter(session => session.finished_at).length,
    step: code(latest?.event_name),
    view: code(latest?.event_metadata.view_name),
    error_type: code(
      latest?.event_metadata.error_type ?? exit?.error?.error_type,
    ),
    error_code: code(
      latest?.event_metadata.error_code ?? exit?.error?.error_code,
    ),
    exit: code(exit?.metadata?.status),
  };
}

/**
 * Logs a sign-in's progress each time it changes, so checking every few
 * seconds adds a line only when something happened.
 */
export function createLinkProgressLog() {
  const last = new Map<string, string>();
  return {
    report(sessionId: string, sessions: LinkTokenGetSessionsResponse[]) {
      const progress = linkProgress(sessions);
      const key = JSON.stringify(progress);
      if (last.get(sessionId) === key) return;
      last.set(sessionId, key);
      log.info('plaid.link', progress);
    },
    forget(sessionId: string) {
      last.delete(sessionId);
    },
  };
}
