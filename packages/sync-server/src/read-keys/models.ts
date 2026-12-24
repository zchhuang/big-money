// Read-only keys: contracts and the list of what one may ask for. No storage
// or HTTP.

/** Starts every key, so one is recognizable wherever it turns up. */
export const READ_KEY_PREFIX = 'bmread_';
export const READ_KEY_AUTH_METHOD = 'read-key';
export const MAX_READ_KEYS = 10;
export const MAX_READ_KEY_NAME_LENGTH = 60;
/** How stale "last used" may be, so that reading does not write each time. */
export const LAST_USED_STEP_SECONDS = 5 * 60;

export type ReadKey = {
  id: string;
  name: string;
  /** Unix seconds. */
  createdAt: number;
  lastUsedAt: number | null;
};

/** The key itself is shown once, when it is made. */
export type CreatedReadKey = ReadKey & { key: string };

export type ReadKeyError =
  | 'invalid-read-key-name'
  | 'too-many-read-keys'
  | 'read-key-not-found';

// Everything a read key opens; any other route refuses it. `/sync/sync` takes
// a key only when the request brings no changes (app-sync.ts checks).
const READ_KEY_ROUTES: ReadonlySet<string> = new Set([
  'GET /account/validate',
  'GET /sync/list-user-files',
  'GET /sync/get-user-file-info',
  'GET /sync/download-user-file',
  // The salt and test value of an end-to-end encrypted budget, never its key.
  'POST /sync/user-get-key',
  'POST /sync/sync',
  // Figures the app works out from the bank's records, which no budget holds:
  // what an account is, what investments are worth, and how fresh it all is.
  'POST /financial/accounts',
  'POST /financial/portfolio/overview',
  'POST /financial/portfolio/holdings',
  'GET /plaid/freshness',
  // Public prices already stored on the server. With a key these ask no
  // provider and store nothing (market-data/router.ts).
  'POST /market-data/search',
  'POST /market-data/history',
  // The person's watchlists, with their notes and targets: a read only.
  'POST /watchlists/list',
  // The person's logged orders, with their rationale and notes: a read only.
  'POST /trade-orders/list',
]);

export function readKeyOpens(method: string, path: string): boolean {
  return READ_KEY_ROUTES.has(`${method} ${path}`);
}

export function isReadKey(token: unknown): token is string {
  return typeof token === 'string' && token.startsWith(READ_KEY_PREFIX);
}

export function normalizeReadKeyName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name && name.length <= MAX_READ_KEY_NAME_LENGTH ? name : null;
}
