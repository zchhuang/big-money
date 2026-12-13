import type {
  AccountCollection,
  BankConnectionAction,
  BankConnectionHealth,
  BankConnectionHistory,
} from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

/** How long ago, compactly: `now`, `4m`, `3h`, `2d`, in the person's language. */
export function formatAge(t: TFunction, iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return t('now');
  if (minutes < 60) return t('{{count}}m', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return t('{{count}}h', { count: hours });
  return t('{{count}}d', { count: Math.floor(hours / 24) });
}

/** The line under a status that is not ok: when it last worked. */
export function lastSuccess(t: TFunction, iso: string, now: number): string {
  if (now - Date.parse(iso) < 60_000) return t('last ok just now');
  return t('last ok {{age}} ago', { age: formatAge(t, iso, now) });
}

/** How an account was last collected through one connection, if it was. */
export function collectionThrough(
  // Optional: a server from before collections were listed sends none.
  account: { collections?: AccountCollection[] },
  provider: string,
  connectionId: string,
): AccountCollection | null {
  return (
    (account.collections ?? []).find(
      entry =>
        entry.provider === provider && entry.connectionId === connectionId,
    ) ?? null
  );
}

/**
 * The line under a bank account: when a refresh last brought it, or that the
 * last refresh left it out, so nothing new arrives for it. Null before any
 * collection was recorded.
 */
export function accountCollection(
  t: TFunction,
  collection: AccountCollection | null,
  now: number,
): { text: string; isMissing: boolean } | null {
  if (collection === null) return null;
  // Left out, but never dated: flagged without an age.
  if (collection.seenAt === null) {
    return collection.missing
      ? { text: t('! not in the last refresh'), isMissing: true }
      : null;
  }
  const isRecent = now - Date.parse(collection.seenAt) < 60_000;
  const age = formatAge(t, collection.seenAt, now);
  if (collection.missing) {
    return {
      text: isRecent
        ? t('! not in the last refresh · last seen just now')
        : t('! not in the last refresh · last seen {{age}} ago', { age }),
      isMissing: true,
    };
  }
  return {
    text: isRecent ? t('updated just now') : t('updated {{age}} ago', { age }),
    isMissing: false,
  };
}

/** The quiet line under a working connection's name. */
export function refreshSchedule(
  t: TFunction,
  refreshEveryMs: number | null,
): string {
  if (refreshEveryMs === null) {
    return t('Plaid · this server does not refresh in the background');
  }
  const hours = Math.round(refreshEveryMs / 3_600_000);
  return hours >= 1
    ? t('Plaid · refreshes every {{count}} hours', { count: hours })
    : t('Plaid · refreshes every {{count}} minutes', {
        count: Math.max(1, Math.round(refreshEveryMs / 60_000)),
      });
}

export type StatusTone = 'ok' | 'quiet' | 'attention' | 'error';

/**
 * Signing in again is the fix; the row offers Reconnect. For `reconnect`
 * that sign-in adds a new connection that replaces this one.
 */
export function needsSignIn(action: BankConnectionAction | null) {
  return (
    action === 'reauthorize' ||
    action === 'reauthorize_soon' ||
    action === 'reconnect'
  );
}

function problem(t: TFunction, action: BankConnectionAction | null) {
  switch (action) {
    case 'reauthorize':
      return t('login expired');
    case 'reauthorize_soon':
      return t('login expires soon');
    case 'reconnect':
      return t('connection removed');
    case 'unsupported':
      return t('not supported');
    case 'configuration':
      return t('server setup needed');
    case 'user_input':
      return t('waiting for you');
    case 'fix_input':
      return t('data unreadable');
    default:
      return t('refresh failed');
  }
}

/**
 * The status at the right of a connection row, in DESIGN.md's Source Health
 * shape: `ok · 4m` when healthy, `! login expired` when it needs the user.
 * The tone is never the only signal: each status also has its own words.
 */
export function connectionStatus(
  t: TFunction,
  health: BankConnectionHealth,
  now: number,
): { label: string; tone: StatusTone } {
  // Still collecting, but the person should sign in again before it stops.
  if (
    health.action === 'reauthorize_soon' &&
    health.state !== 'action_needed'
  ) {
    return { label: `! ${t('login expires soon')}`, tone: 'attention' };
  }
  switch (health.state) {
    case 'healthy':
      return {
        label: health.lastSuccessAt
          ? t('ok · {{age}}', {
              age: formatAge(t, health.lastSuccessAt, now),
            })
          : t('ok'),
        tone: 'ok',
      };
    case 'refreshing':
      return { label: t('refreshing…'), tone: 'quiet' };
    case 'pending':
      return { label: t('not collected yet'), tone: 'quiet' };
    case 'retrying':
      return { label: t('retrying'), tone: 'attention' };
    case 'stale':
      return {
        label: health.lastSuccessAt
          ? `! ${t('stale · {{age}}', { age: formatAge(t, health.lastSuccessAt, now) })}`
          : `! ${t('stale')}`,
        tone: 'attention',
      };
    case 'action_needed':
      return { label: `! ${problem(t, health.action)}`, tone: 'error' };
    default:
      return { label: health.state, tone: 'quiet' };
  }
}

/**
 * One sentence under the connection's name saying what is wrong and what
 * fixes it, in the app's own words (the server's message is not translated).
 * Null when nothing needs saying.
 */
export function connectionHint(
  t: TFunction,
  health: BankConnectionHealth,
): string | null {
  if (health.state === 'retrying') {
    return t('The last refresh failed. Trying again automatically.');
  }
  // A login that expires soon is the one thing the person can fix, so it
  // leads even when the data is also stale.
  if (health.state === 'stale' && health.action !== 'reauthorize_soon') {
    return t('This has not refreshed for a while. Try Refresh now.');
  }
  if (
    health.state !== 'action_needed' &&
    health.action !== 'reauthorize_soon'
  ) {
    return null;
  }
  switch (health.action) {
    case 'reauthorize':
      return t('Sign in to this bank again to resume collecting.');
    case 'reauthorize_soon':
      return t(
        'The bank login expires soon. Sign in again to keep collecting.',
      );
    case 'reconnect':
      return t(
        'The bank no longer knows this connection. Reconnect to add it again.',
      );
    case 'unsupported':
      return t('This bank or product cannot be collected.');
    case 'configuration':
      return t('The server is not set up for this connection.');
    case 'user_input':
      return t('The bank is waiting for you to finish a step.');
    case 'fix_input':
      return t('The data from this bank could not be read.');
    default:
      return t(
        'Refreshing stopped after several tries. Try Refresh now later.',
      );
  }
}

/** A failed action or load, explained without its reason code. */
export function describeError(t: TFunction, reason: string): string {
  switch (reason) {
    case 'plaid-link-exited':
      return t('The bank sign-in was closed before it finished.');
    case 'plaid-link-expired':
      return t('The bank sign-in took too long. Start again.');
    case 'plaid-session-not-found':
      return t('That bank sign-in is no longer available. Start again.');
    case 'plaid-product-not-initialized':
      return t('This connection has no investment accounts to load.');
    case 'plaid-product-not-supported':
      return t('This bank does not offer investments for this connection.');
    case 'jobs-not-running':
      return t(
        'This server does not refresh connections in the background, so Refresh now and Load history are unavailable.',
      );
    case 'network-failure':
      return t(
        'Could not reach the server. Check your connection and try again.',
      );
    case 'unauthorized':
    case 'token-expired':
      return t('Your session ended. Sign in again.');
    case 'plaid-provider-error':
      return t(
        'Plaid could not complete that request. Try again in a few minutes.',
      );
    case 'plaid-item-not-found':
      return t('That connection no longer exists.');
    case 'financial-account-already-mapped':
      return t(
        'That account was changed somewhere else meanwhile. Reload the page and choose again.',
      );
    case 'request-failed':
      return t('That change could not be saved. Try again.');
    case 'financial-mapping-lost':
      return t(
        'The change failed, and the previous budget account could not be restored, so this account is not importing. Choose again.',
      );
    case 'financial-account-looks-mapped':
      return t(
        'This looks like a bank account already importing into this budget through an earlier link, so it was not imported. If it is a different account, say so above, then choose again.',
      );
    case 'financial-distinct-changed':
      return t(
        'This bank account now looks like a different account than the one shown. Reload the page and check it again.',
      );
    case 'financial-replace-mismatch':
      return t(
        'The account this was replacing changed somewhere else. Reload the page and choose again.',
      );
    case 'financial-mapping-changed':
      return t(
        "This account's budget account was changed somewhere else. Choose again.",
      );
    case 'financial-preview-changed':
      return t(
        "The bank's transactions changed since this preview. Check the new one, then import.",
      );
    case 'financial-adoption-changed':
      return t(
        'One of the transactions you chose to keep changed since the preview, so nothing was imported or kept. Check the new preview.',
      );
    case 'financial-adoption-failed':
      return t(
        'Your transactions could not be kept, so nothing was imported. Try again.',
      );
    case 'financial-adoption-not-undone':
      return t(
        'Your transactions could not be kept, and the import could not be cancelled: this account may now import without them, adding copies. Choose "Don\'t import" for it, then try again.',
      );
    case 'financial-sync-in-progress':
      return t('A bank sync is running. Try again when it finishes.');
    case 'account-closed':
      return t('That budget account is closed. Choose another.');
    case 'investment-needs-off-budget':
      return t(
        'An investment account can only go to an off-budget account, where its market value is not counted as income or spending. Choose an off-budget account, or create a new account.',
      );
    case 'account-not-found':
      return t('That budget account no longer exists. Choose another.');
    case 'financial-account-not-mapped':
      return t('That account was not going to this budget.');
    case 'invalid-account-name':
      return t('The new budget account needs a name.');
    case 'plaid-token-unreadable':
      return t(
        "The server cannot read this connection's stored data, so it was kept. Ask whoever runs the server to check its Plaid encryption key.",
      );
    case 'plaid-operation-failed':
    case 'internal':
    case 'parse-json':
      return t(
        'The server could not finish connecting the bank. Come back to this page later to try again.',
      );
    default:
      return t('Something went wrong. Try again.');
  }
}

const DAY_MS = 86_400_000;

// A calendar date as month and year, in the person's language.
function monthOf(date: string, language: string | undefined) {
  const options = {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  } as const;
  const day = new Date(`${date}T00:00:00Z`);
  try {
    return new Intl.DateTimeFormat(language, options).format(day);
  } catch {
    // A language tag Intl does not know, such as i18next's `cimode`.
    return new Intl.DateTimeFormat(undefined, options).format(day);
  }
}

// Why a history load stopped, from the connector's action. Unknown or
// missing actions say nothing more than that it stopped.
function historyFailure(t: TFunction, reason: BankConnectionAction | null) {
  switch (reason) {
    case 'wait':
      return t('Plaid could not be reached. Try again later.');
    case 'reauthorize':
    case 'reauthorize_soon':
      return t('Sign in to this bank again, then load history.');
    case 'reconnect':
      return t('Connect this bank again.');
    case 'user_input':
      return t('Finish the step this bank asked for, then load history.');
    case 'unsupported':
      return t('This connection has no investment history to load.');
    case 'fix_input':
      return t("Plaid's investment history could not be read.");
    case 'configuration':
      return t('The server is not set up to load it.');
    default:
      return null;
  }
}

/** The line about a connection's investment history. */
export function historyStatus(
  t: TFunction,
  history: BankConnectionHistory,
  language?: string,
): string {
  const since = history.from && monthOf(history.from, language);
  // The latest days read lag more than a few days behind the server's
  // today (the target is two years before it): say the span instead.
  const serverToday = Date.parse(`${history.target}T00:00:00Z`) + 730 * DAY_MS;
  const lagDays = history.to
    ? (serverToday - Date.parse(`${history.to}T00:00:00Z`)) / DAY_MS
    : 0;
  if (
    (history.state === 'complete' || history.state === 'incomplete') &&
    since &&
    history.to &&
    lagDays > 3
  ) {
    return t('Investment activity {{since}} – {{until}}', {
      since,
      until: monthOf(history.to, language),
    });
  }
  switch (history.state) {
    case 'loading':
      return since
        ? t('Loading investment history · since {{since}}', { since })
        : t('Loading investment history');
    case 'failed': {
      const why = historyFailure(t, history.reason);
      return why
        ? t('Loading investment history stopped. {{why}}', { why })
        : t('Loading investment history stopped');
    }
    default:
      return since
        ? t('Investment activity since {{since}}', { since })
        : t('Investment history not loaded');
  }
}
