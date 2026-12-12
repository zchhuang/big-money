/**
 * Set to `1` by the e2e harness (`packages/desktop-client/e2e/server/`) so
 * parallel Playwright workers on one machine hit neither the request limit
 * nor the failed sign-in limit. Test-only: it works only on a server started
 * with `NODE_ENV` exactly `test`, which the harness sets and no deployment
 * does (a bare `node`, `yarn start:server` and the desktop app's server
 * leave it unset; the Docker images set `production`).
 */
export const TEST_ONLY_NO_RATE_LIMIT_ENV =
  'BIG_MONEY_TEST_ONLY_DISABLE_RATE_LIMIT';

type Env = Partial<Record<string, string>>;

function hasTestOnlyLimitsOff(env: Env): boolean {
  return env.NODE_ENV === 'test' && env[TEST_ONLY_NO_RATE_LIMIT_ENV] === '1';
}

/** Whether the server limits requests per client (500 a minute). */
export function isRateLimited(env: Env): boolean {
  if (env.NODE_ENV === 'development') {
    return false;
  }
  return !hasTestOnlyLimitsOff(env);
}

/**
 * Whether failed sign-ups, log-ins and password changes are limited per
 * client (src/app-account.js). Unlike the request limit, this stays on in
 * development; only the e2e switch turns it off, because a run's parallel
 * workers all sign in from one address at once.
 */
export function areAuthAttemptsLimited(env: Env): boolean {
  return !hasTestOnlyLimitsOff(env);
}
