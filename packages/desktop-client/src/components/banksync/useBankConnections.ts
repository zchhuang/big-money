import { useEffect, useRef, useState } from 'react';

import { send } from '@actual-app/core/platform/client/connection';
import type { BankConnectionEntity } from '@actual-app/core/types/models';

// Reasons the section has nothing to show rather than an error to report:
// bank connections need a sync server, a signed-in person, a synced budget
// and Plaid configured on the server.
const UNAVAILABLE = new Set([
  'plaid-not-configured',
  'no-server',
  'unauthorized',
  'budget-not-synced',
]);
// Completion answers worth asking again: the person is still in Plaid, or
// the request failed on the way. Anything else ends the wait.
const KEEP_WAITING = new Set([
  'plaid-link-pending',
  'network-failure',
  'internal',
  'parse-json',
  'plaid-provider-error',
  'plaid-operation-failed',
]);
export const LIST_POLL_MS = 5_000;
export const LINK_POLL_MS = 3_000;
// Used only when the server gave no expiration for the session.
const LINK_FALLBACK_MS = 30 * 60_000;
// A sign-in started here survives leaving the page: on return the app picks
// the wait up again, so a bank linked meanwhile is not lost.
export const PENDING_LINK_KEY = 'big-money.pending-bank-link';

type PendingLink = {
  sessionId: string;
  url: string;
  deadline: number;
  connectionId?: string;
};

export type LinkState =
  | { status: 'idle' }
  | { status: 'starting'; connectionId?: string }
  | { status: 'waiting'; connectionId?: string; url: string }
  | { status: 'error'; error: string };

function readPending(): PendingLink | null {
  try {
    const raw = window.localStorage.getItem(PENDING_LINK_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === 'object' &&
      value !== null &&
      'sessionId' in value &&
      'url' in value &&
      'deadline' in value &&
      typeof value.sessionId === 'string' &&
      typeof value.url === 'string' &&
      typeof value.deadline === 'number'
    ) {
      const connectionId =
        'connectionId' in value && typeof value.connectionId === 'string'
          ? value.connectionId
          : undefined;
      return {
        sessionId: value.sessionId,
        url: value.url,
        deadline: value.deadline,
        connectionId,
      };
    }
  } catch {
    // Unreadable storage holds no wait worth resuming.
  }
  return null;
}
function writePending(pending: PendingLink | null) {
  try {
    if (pending) {
      window.localStorage.setItem(PENDING_LINK_KEY, JSON.stringify(pending));
    } else {
      window.localStorage.removeItem(PENDING_LINK_KEY);
    }
  } catch {
    // Without storage the wait still runs; it just cannot be resumed.
  }
}

// Polled only while the data is about to change: a refresh running or
// queued, a retry, or a first collection due within the minute.
function isMoving(connection: BankConnectionEntity, now: number) {
  const { state, nextRunAt } = connection.health;
  if (state === 'refreshing' || state === 'retrying') return true;
  return (
    state === 'pending' &&
    nextRunAt !== null &&
    Date.parse(nextRunAt) - now < 60_000
  );
}

function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function useBankConnections() {
  const [connections, setConnections] = useState<BankConnectionEntity[]>([]);
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  // Whether the list was read at least once; an empty list means "none"
  // only then.
  const [loaded, setLoaded] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  // A failed Refresh now or Disconnect; a later list read keeps it.
  const [actionError, setActionError] = useState<string | null>(null);
  const [link, setLink] = useState<LinkState>({ status: 'idle' });
  // When the list was last read; "due soon" is judged against it.
  const [loadedAt, setLoadedAt] = useState(0);
  const linkRun = useRef(0);
  const loadRun = useRef(0);

  async function load() {
    const run = ++loadRun.current;
    const result = await send('bank-connections-get');
    // A slower, older read must not overwrite a newer one.
    if (run !== loadRun.current) return;
    setLoading(false);
    if ('error' in result) {
      const unavailable = UNAVAILABLE.has(result.error);
      setAvailable(!unavailable);
      setListError(unavailable ? null : result.error);
      return;
    }
    setAvailable(true);
    setLoaded(true);
    setListError(null);
    setConnections(result.data);
    setLoadedAt(Date.now());
  }

  async function wait(pending: PendingLink) {
    const run = ++linkRun.current;
    setLink({
      status: 'waiting',
      connectionId: pending.connectionId,
      url: pending.url,
    });
    while (Date.now() < pending.deadline) {
      await delay(LINK_POLL_MS);
      if (run !== linkRun.current) return;
      const done = await send('bank-connection-link-complete', {
        sessionId: pending.sessionId,
      });
      if (run !== linkRun.current) return;
      if (!('error' in done)) {
        writePending(null);
        setLink({ status: 'idle' });
        await load();
        return;
      }
      if (!KEEP_WAITING.has(done.error)) {
        writePending(null);
        setLink({ status: 'error', error: done.error });
        return;
      }
    }
    writePending(null);
    setLink({ status: 'error', error: 'plaid-link-expired' });
  }

  useEffect(() => {
    void load();
    const pending = readPending();
    if (pending && pending.deadline > Date.now()) void wait(pending);
    else if (pending) writePending(null);
    const runs = linkRun;
    return () => {
      // Stops polling here; the stored wait resumes on the next visit.
      runs.current++;
    };
  }, []);

  const moving = connections.some(connection => isMoving(connection, loadedAt));
  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(() => void load(), LIST_POLL_MS);
    return () => clearInterval(timer);
  }, [moving]);

  /**
   * Opens Plaid's Hosted Link in a new tab and waits for the person to
   * finish there. With a connection id it is update mode: sign in again.
   */
  async function connect(connectionId?: string) {
    const run = ++linkRun.current;
    setActionError(null);
    setLink({ status: 'starting', connectionId });
    const started = await send('bank-connection-link', { connectionId });
    if (run !== linkRun.current) return;
    if ('error' in started) {
      setLink({ status: 'error', error: started.error });
      return;
    }
    const expires = Date.parse(started.data.expiration);
    const pending: PendingLink = {
      sessionId: started.data.sessionId,
      url: started.data.url,
      deadline: Number.isNaN(expires) ? Date.now() + LINK_FALLBACK_MS : expires,
      connectionId,
    };
    writePending(pending);
    window.Actual.openURLInBrowser(pending.url);
    await wait(pending);
  }

  /** The person gave up on this sign-in; a later visit does not resume it. */
  function cancelLink() {
    linkRun.current++;
    writePending(null);
    setLink({ status: 'idle' });
  }

  async function refresh(connectionId: string) {
    setActionError(null);
    const result = await send('bank-connection-refresh', { connectionId });
    if ('error' in result) setActionError(result.error);
    await load();
  }

  async function remove(connectionId: string) {
    setActionError(null);
    const result = await send('bank-connection-remove', { connectionId });
    if ('error' in result) setActionError(result.error);
    await load();
  }

  return {
    connections,
    available,
    loading,
    loaded,
    listError,
    actionError,
    link,
    connect,
    cancelLink,
    refresh,
    remove,
  };
}
