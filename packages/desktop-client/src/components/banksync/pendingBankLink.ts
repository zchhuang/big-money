// A Hosted Link sign-in started on this browser, kept so that leaving the
// page and coming back picks the wait up again. Each is stored under its
// scope (server, signed-in account, budget), so on a shared browser another
// person never sees or finishes it; an explicit sign-out clears them all.
const PREFIX = 'big-money.pending-bank-link:';

export type PendingBankLink = {
  sessionId: string;
  url: string;
  deadline: number;
  /** Update mode: the connection being signed in again. */
  connectionId?: string;
  /** A new connection that replaces this dead one once it succeeds. */
  replaces?: string;
  /** Consent for this product; adding it runs again once given. */
  product?: 'investments';
};

function storageKey(scope: string) {
  return PREFIX + scope;
}

function optionalText(value: object, field: string) {
  const found: unknown = Reflect.get(value, field);
  return typeof found === 'string' ? found : undefined;
}

export function readPendingBankLink(scope: string): PendingBankLink | null {
  try {
    const raw = window.localStorage.getItem(storageKey(scope));
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (
      typeof value !== 'object' ||
      value === null ||
      Reflect.get(value, 'scope') !== scope
    ) {
      return null;
    }
    const sessionId = optionalText(value, 'sessionId');
    const url = optionalText(value, 'url');
    const deadline: unknown = Reflect.get(value, 'deadline');
    if (!sessionId || !url || typeof deadline !== 'number') return null;
    return {
      sessionId,
      url,
      deadline,
      connectionId: optionalText(value, 'connectionId'),
      replaces: optionalText(value, 'replaces'),
      ...(optionalText(value, 'product') === 'investments'
        ? { product: 'investments' as const }
        : {}),
    };
  } catch {
    // Unreadable storage holds no wait worth resuming.
    return null;
  }
}

export function writePendingBankLink(
  scope: string,
  pending: PendingBankLink | null,
) {
  try {
    if (pending) {
      window.localStorage.setItem(
        storageKey(scope),
        JSON.stringify({ ...pending, scope }),
      );
    } else {
      window.localStorage.removeItem(storageKey(scope));
    }
  } catch {
    // Without storage the wait still runs; it just cannot be resumed.
  }
}

/**
 * Forgets the pending sign-ins on this browser: all of them on sign-out, or
 * all but one account's when an account signs in.
 */
export function clearPendingBankLinks({ except }: { except?: string } = {}) {
  try {
    const keys: string[] = [];
    for (let index = 0; index < window.localStorage.length; index++) {
      const key = window.localStorage.key(index);
      if (!key?.startsWith(PREFIX)) continue;
      // The scope is "server|account|budget". The server URL may hold "|";
      // the account and budget ids (UUIDs) never do, so the account is
      // always the second-last part.
      if (except !== undefined && key.split('|').at(-2) === except) continue;
      keys.push(key);
    }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // Nothing stored can be read back either.
  }
}
