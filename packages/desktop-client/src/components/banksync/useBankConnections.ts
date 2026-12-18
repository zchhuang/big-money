import { useEffect, useRef, useState } from 'react';

import { send } from '@actual-app/core/platform/client/connection';
import { isElectron } from '@actual-app/core/shared/environment';
import type { BankConnectionEntity } from '@actual-app/core/types/models';
import { useQueryClient } from '@tanstack/react-query';

import { alertQueries } from '#components/alerts/queries';
import { useOnVisible } from '#hooks/useOnVisible';

import { readPendingBankLink, writePendingBankLink } from './pendingBankLink';
import type { PendingBankLink } from './pendingBankLink';

// Reasons the section has nothing to show rather than an error to report:
// bank connections need a sync server, a signed-in person, a synced budget
// and Plaid configured on the server.
const UNAVAILABLE = new Set([
  'plaid-not-configured',
  'no-server',
  'unauthorized',
  'budget-not-synced',
]);
// Completion failures worth asking again, a few times and more slowly each
// time: the request failed on the way, or Plaid did. Past the limit the
// wait stops but stays stored, so the next visit tries again.
const RETRY = new Set([
  'network-failure',
  'internal',
  'parse-json',
  'plaid-provider-error',
  'plaid-operation-failed',
]);
// The person's session ended: stop asking, but keep the wait so that a
// sign-in they finished at the bank completes after they sign in here.
const SIGNED_OUT = new Set(['unauthorized', 'token-expired']);
export const LIST_POLL_MS = 5_000;
// A list that keeps "moving" this long is stuck; stop asking until the
// person does something.
export const LIST_POLL_LIMIT_MS = 10 * 60_000;
// A history load can wait out retries for half an hour or more: past the
// limit the list is still read, but only this often, while one loads.
export const HISTORY_POLL_MS = 60_000;
export const LINK_POLL_MS = 3_000;
const LINK_POLL_MAX_MS = 60_000;
export const LINK_MAX_FAILURES = 5;
// Used only when the server gave no expiration for the session.
const LINK_FALLBACK_MS = 30 * 60_000;

export type LinkState =
  | { status: 'idle' }
  | { status: 'starting'; connectionId?: string }
  | {
      status: 'waiting';
      connectionId?: string;
      url: string;
      /** Whether a tab was opened for it; a blocked one was not. */
      opened: boolean;
    }
  | { status: 'error'; error: string };

/** What a sign-in is for: repair a connection, or replace a dead one. */
export type LinkTarget = {
  connectionId?: string;
  replaces?: string;
  /** Update mode for consent to this product, then add it. */
  product?: 'investments';
};

// Polled only while the data is about to change: a refresh running or
// queued, a retry, a first collection due within the minute, or a history
// load.
function isMoving(connection: BankConnectionEntity, now: number) {
  if (connection.history?.state === 'loading') return true;
  const { state, nextRunAt } = connection.health;
  if (state === 'refreshing' || state === 'retrying') return true;
  return (
    state === 'pending' &&
    nextRunAt !== null &&
    Date.parse(nextRunAt) - now < 60_000
  );
}

/**
 * After a connection's health changes, alerts are read again at once and
 * once more a little later: the server evaluates alerts in a job that runs
 * just after the refresh's result is recorded (docs/big-money/ALERTS.md).
 */
export const ALERTS_RECHECK_MS = 5_000;

// What alerts depend on: each connection's health state and action.
function healthKey(connections: BankConnectionEntity[]) {
  return connections
    .map(
      ({ provider, connectionId, health }) =>
        `${provider}:${connectionId}:${health.state}:${health.action ?? ''}`,
    )
    .sort()
    .join('|');
}

// Waits `ms`, or less if `wake` is called first.
function pause(ms: number, wake: { current: (() => void) | null }) {
  return new Promise<void>(resolve => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      if (wake.current === done) wake.current = null;
      resolve();
    }
    wake.current = done;
  });
}

// Opened inside the click, before any request, so a browser's popup
// blocker allows it; its address is set once the session exists. The
// desktop app opens the system browser instead.
function openSignInTab(): Window | null {
  if (isElectron()) return null;
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  return tab;
}

/**
 * Opens the sign-in again from a click (the tab was blocked or closed),
 * without an opener so Plaid's page cannot reach back into the app.
 */
export function reopenSignIn(url: string) {
  if (isElectron()) window.Actual.openURLInBrowser(url);
  else window.open(url, '_blank', 'noopener,noreferrer');
}

export function useBankConnections() {
  const [connections, setConnections] = useState<BankConnectionEntity[]>([]);
  const [available, setAvailable] = useState(false);
  // Why connections are off, when they are: the server has no Plaid keys,
  // or this budget cannot reach the server.
  const [unavailableReason, setUnavailableReason] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  // Whether the list was read at least once; an empty list means "none"
  // only then.
  const [loaded, setLoaded] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  // A failed Refresh now or Disconnect; a later list read keeps it.
  const [actionError, setActionError] = useState<string | null>(null);
  const [link, setLink] = useState<LinkState>({ status: 'idle' });
  // The connection whose investments need the person's consent first.
  const [consentFor, setConsentFor] = useState<string | null>(null);
  // The connections an Add investments request is in flight for.
  const [adding, setAdding] = useState<string[]>([]);
  // The connection a sign-in on this page just added or repaired.
  const [justConnected, setJustConnected] = useState<string | null>(null);
  // When the list was last read; "due soon" is judged against it.
  const [loadedAt, setLoadedAt] = useState(0);
  // Bumped by the person's own actions to start list polling again.
  const [pollRound, setPollRound] = useState(0);
  // Whose sign-in a stored wait belongs to; null until known.
  const scope = useRef<string | null>(null);
  const linkRun = useRef(0);
  const loadRun = useRef(0);
  const queryClient = useQueryClient();
  const lastHealth = useRef<string | null>(null);

  // A refresh ending (or a sign-in fixing a login) is seen here first:
  // update the alerts count without waiting for the inbox's own poll.
  const health = loaded ? healthKey(connections) : null;
  useEffect(() => {
    if (health === null) return;
    const changed =
      lastHealth.current !== null && lastHealth.current !== health;
    lastHealth.current = health;
    if (!changed) return;
    const refreshAlerts = () =>
      void queryClient.invalidateQueries({ queryKey: alertQueries.all() });
    refreshAlerts();
    const recheck = setTimeout(refreshAlerts, ALERTS_RECHECK_MS);
    return () => clearTimeout(recheck);
  }, [health, queryClient]);

  async function load() {
    const run = ++loadRun.current;
    const result = await send('bank-connections-get');
    // A slower, older read must not overwrite a newer one.
    if (run !== loadRun.current) return;
    setLoading(false);
    if ('error' in result) {
      const unavailable = UNAVAILABLE.has(result.error);
      setAvailable(!unavailable);
      setUnavailableReason(unavailable ? result.error : null);
      setListError(unavailable ? null : result.error);
      return;
    }
    setAvailable(true);
    setUnavailableReason(null);
    setLoaded(true);
    setListError(null);
    setConnections(result.data);
    setLoadedAt(Date.now());
  }

  // What happened to the wait before the scope was known: undefined when
  // nothing did, null when one was stopped or finished (an earlier stored
  // wait must go too), otherwise the one to store once the scope arrives.
  const unsaved = useRef<PendingBankLink | null | undefined>(undefined);
  // Ends the wait between checks early. On a phone the app sleeps while the
  // person is at their bank, and the server may have finished the sign-in
  // meanwhile, so coming back checks at once.
  const wakeLink = useRef<(() => void) | null>(null);
  useOnVisible(() => {
    wakeLink.current?.();
    void load();
  });
  function remember(pending: PendingBankLink | null) {
    if (scope.current) writePendingBankLink(scope.current, pending);
    else unsaved.current = pending;
  }

  async function wait(pending: PendingBankLink, opened: boolean) {
    const run = ++linkRun.current;
    setLink({
      status: 'waiting',
      connectionId: pending.connectionId,
      url: pending.url,
      opened,
    });
    let failures = 0;
    while (Date.now() < pending.deadline) {
      await pause(
        Math.min(LINK_POLL_MS * 2 ** failures, LINK_POLL_MAX_MS),
        wakeLink,
      );
      if (run !== linkRun.current) return;
      const done = await send('bank-connection-link-complete', {
        sessionId: pending.sessionId,
      });
      if (run !== linkRun.current) return;
      if (!('error' in done)) {
        remember(null);
        setLink({ status: 'idle' });
        setJustConnected(done.data.connectionId);
        if (pending.product === 'investments' && pending.connectionId) {
          // Consent given: adding them works now.
          await addInvestments(pending.connectionId);
          return;
        }
        if (pending.replaces) {
          // The new connection works, so the dead one it replaces can go.
          const removed = await send('bank-connection-remove', {
            connectionId: pending.replaces,
          });
          if ('error' in removed) setActionError(removed.error);
        }
        setPollRound(round => round + 1);
        await load();
        return;
      }
      if (done.error === 'plaid-link-pending') {
        failures = 0;
        continue;
      }
      if (RETRY.has(done.error) && ++failures < LINK_MAX_FAILURES) continue;
      if (!RETRY.has(done.error) && !SIGNED_OUT.has(done.error)) {
        remember(null);
      }
      setLink({ status: 'error', error: done.error });
      return;
    }
    remember(null);
    setLink({ status: 'error', error: 'plaid-link-expired' });
  }

  useEffect(() => {
    void load();
    let active = true;
    const runs = linkRun;
    const run = runs.current;
    void (async () => {
      const result = await send('bank-connection-link-scope');
      if ('error' in result || !active) return;
      scope.current = result.data;
      // A sign-in started meanwhile on this page takes precedence.
      if (runs.current !== run) {
        if (unsaved.current !== undefined) {
          writePendingBankLink(result.data, unsaved.current);
          unsaved.current = undefined;
        }
        return;
      }
      const pending = readPendingBankLink(result.data);
      if (pending && pending.deadline > Date.now()) void wait(pending, false);
      else if (pending) writePendingBankLink(result.data, null);
    })();
    return () => {
      active = false;
      // Stops polling here; the stored wait resumes on the next visit.
      runs.current++;
    };
  }, []);

  const moving = connections.some(connection => isMoving(connection, loadedAt));
  const historyLoading = connections.some(
    connection => connection.history?.state === 'loading',
  );
  useEffect(() => {
    if (!moving) return;
    const until = Date.now() + LIST_POLL_LIMIT_MS;
    let slow: ReturnType<typeof setInterval> | undefined;
    const timer = setInterval(() => {
      if (Date.now() <= until) {
        void load();
        return;
      }
      clearInterval(timer);
      // A history load still running past the limit is checked slowly.
      if (historyLoading) {
        slow = setInterval(() => void load(), HISTORY_POLL_MS);
      }
    }, LIST_POLL_MS);
    return () => {
      clearInterval(timer);
      clearInterval(slow);
    };
  }, [moving, historyLoading, pollRound]);

  async function start(target: LinkTarget, tab: Window | null) {
    const run = ++linkRun.current;
    setActionError(null);
    setLink({ status: 'starting', connectionId: target.connectionId });
    let current = target;
    let started = await send('bank-connection-link', {
      connectionId: current.connectionId,
      ...(current.product ? { product: current.product } : {}),
    });
    // Plaid no longer has the Item, so signing in again cannot repair it:
    // add a new connection and drop the old one once that works.
    if (
      'error' in started &&
      started.error === 'plaid-item-needs-new-link' &&
      current.connectionId
    ) {
      current = { replaces: current.connectionId };
      started = await send('bank-connection-link', {});
    }
    if (run !== linkRun.current || 'error' in started) {
      tab?.close();
      if (run === linkRun.current && 'error' in started) {
        setLink({ status: 'error', error: started.error });
      }
      return;
    }
    const expires = Date.parse(started.data.expiration);
    const pending: PendingBankLink = {
      sessionId: started.data.sessionId,
      url: started.data.url,
      deadline: Number.isNaN(expires) ? Date.now() + LINK_FALLBACK_MS : expires,
      ...current,
    };
    remember(pending);
    let opened = true;
    if (tab) tab.location.href = pending.url;
    else if (isElectron()) window.Actual.openURLInBrowser(pending.url);
    else opened = false;
    await wait(pending, opened);
  }

  /**
   * Opens Plaid's Hosted Link in a new tab and waits for the person to
   * finish there. Call it straight from the click: the tab opens before any
   * request so the browser does not block it.
   */
  function connect(target: LinkTarget = {}) {
    void start(target, openSignInTab());
  }

  /** The person gave up on this sign-in; a later visit does not resume it. */
  function cancelLink() {
    linkRun.current++;
    remember(null);
    setLink({ status: 'idle' });
  }

  async function refresh(connectionId: string) {
    setActionError(null);
    const result = await send('bank-connection-refresh', { connectionId });
    if ('error' in result) setActionError(result.error);
    setPollRound(round => round + 1);
    await load();
  }

  /** Starts loading the connection's investment history on the server. */
  async function loadHistory(connectionId: string) {
    setActionError(null);
    const result = await send('bank-connection-load-history', {
      connectionId,
    });
    if ('error' in result) setActionError(result.error);
    setPollRound(round => round + 1);
    await load();
  }

  /**
   * "Add investments". When Plaid needs the person's consent first, the row
   * asks for it; `allowInvestments` then opens update mode from the click.
   */
  async function addInvestments(connectionId: string) {
    setActionError(null);
    setConsentFor(null);
    setAdding(ids => [...ids, connectionId]);
    const result = await send('bank-connection-add-investments', {
      connectionId,
    });
    setAdding(ids => ids.filter(id => id !== connectionId));
    if ('error' in result) {
      if (result.error === 'plaid-consent-required') {
        setConsentFor(connectionId);
      } else {
        setActionError(result.error);
      }
    }
    setPollRound(round => round + 1);
    await load();
  }

  function allowInvestments(connectionId: string) {
    setConsentFor(null);
    connect({ connectionId, product: 'investments' });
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
    unavailableReason,
    loading,
    loaded,
    listError,
    actionError,
    link,
    justConnected,
    connect,
    cancelLink,
    refresh,
    loadHistory,
    addInvestments,
    allowInvestments,
    consentFor,
    adding,
    remove,
  };
}
