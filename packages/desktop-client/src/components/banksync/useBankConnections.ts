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
const LIST_POLL_MS = 5_000;
const LINK_POLL_MS = 3_000;
// Plaid's Hosted Link sessions last 30 minutes.
const LINK_TIMEOUT_MS = 30 * 60_000;

export type LinkState =
  | { status: 'idle' }
  | { status: 'waiting'; connectionId?: string; url?: string }
  | { status: 'error'; error: string };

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

export function useBankConnections() {
  const [connections, setConnections] = useState<BankConnectionEntity[]>([]);
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  // When the list was last read; "due soon" is judged against it.
  const [loadedAt, setLoadedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<LinkState>({ status: 'idle' });
  const linkRun = useRef(0);

  async function load() {
    const result = await send('bank-connections-get');
    setLoading(false);
    if ('error' in result) {
      setAvailable(!UNAVAILABLE.has(result.error));
      setError(UNAVAILABLE.has(result.error) ? null : result.error);
      return;
    }
    setAvailable(true);
    setError(null);
    setConnections(result.data);
    setLoadedAt(Date.now());
  }

  useEffect(() => {
    void load();
    const runs = linkRun;
    return () => {
      // Stops a link wait still polling after the screen closes.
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
    setLink({ status: 'waiting', connectionId });
    const started = await send('bank-connection-link', { connectionId });
    if (run !== linkRun.current) return;
    if ('error' in started) {
      setLink({ status: 'error', error: started.error });
      return;
    }
    // Also offered as a link: a browser may block a tab opened after the
    // request instead of directly on the click.
    setLink({ status: 'waiting', connectionId, url: started.data.url });
    window.Actual.openURLInBrowser(started.data.url);
    const deadline = Date.now() + LINK_TIMEOUT_MS;
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, LINK_POLL_MS));
      if (run !== linkRun.current) return;
      const done = await send('bank-connection-link-complete', {
        sessionId: started.data.sessionId,
      });
      if (run !== linkRun.current) return;
      if (!('error' in done)) {
        setLink({ status: 'idle' });
        await load();
        return;
      }
      if (done.error !== 'plaid-link-pending') {
        setLink({ status: 'error', error: done.error });
        return;
      }
    }
    setLink({ status: 'error', error: 'plaid-link-expired' });
  }

  function cancelLink() {
    linkRun.current++;
    setLink({ status: 'idle' });
  }

  async function refresh(connectionId: string) {
    const result = await send('bank-connection-refresh', { connectionId });
    if ('error' in result) setError(result.error);
    await load();
  }

  async function remove(connectionId: string) {
    const result = await send('bank-connection-remove', { connectionId });
    if ('error' in result) setError(result.error);
    await load();
  }

  return {
    connections,
    available,
    loading,
    error,
    link,
    connect,
    cancelLink,
    refresh,
    remove,
  };
}
