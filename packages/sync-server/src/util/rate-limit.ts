/**
 * Set to `1` by the e2e harness (`packages/desktop-client/e2e/server/`) so
 * parallel Playwright workers on one machine hit neither the request limit
 * nor the failed sign-in limit. Test-only: it is ignored when `NODE_ENV` is
 * `production`.
 */
export const TEST_ONLY_NO_RATE_LIMIT_ENV =
  'BIG_MONEY_TEST_ONLY_DISABLE_RATE_LIMIT';

type Env = Partial<Record<string, string>>;

/** Whether the server limits requests per client (500 a minute). */
export function isRateLimited(env: Env): boolean {
  if (env.NODE_ENV === 'production') {
    return true;
  }
  if (env.NODE_ENV === 'development') {
    return false;
  }
  return env[TEST_ONLY_NO_RATE_LIMIT_ENV] !== '1';
}

/**
 * Whether failed sign-ups, log-ins and password changes are limited per
 * client (src/app-account.js). Unlike the request limit, this stays on in
 * development; only the e2e switch turns it off, because a run's parallel
 * workers all sign in from one address at once.
 */
export function areAuthAttemptsLimited(env: Env): boolean {
  if (env.NODE_ENV === 'production') {
    return true;
  }
  return env[TEST_ONLY_NO_RATE_LIMIT_ENV] !== '1';
}
