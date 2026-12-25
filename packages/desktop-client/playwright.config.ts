import path from 'node:path';

import { defineConfig } from '@playwright/test';

// Every run talks to a Big Money sync server, as the app always does. The
// config starts two, each on a data directory of its own that is removed when
// it stops (e2e/server/start-server.mjs):
// - the app server, which e2e/global-setup.ts claims by signing up one owner;
//   every test but the accounts one signs in as that owner;
// - the accounts server, left unclaimed for e2e/accounts-auth.test.ts;
// - the portfolio server, with the financial store on (and so Plaid
//   configured, with invented credentials), claimed by the same owner, for
//   the portfolio tests' fixture data. The app server keeps Plaid off, so
//   Bank Sync and Alerts look as they do without it.
// With E2E_START_URL (and E2E_ACCOUNTS_START_URL, E2E_PORTFOLIO_START_URL)
// nothing is started: point them at fresh servers. Without
// E2E_PORTFOLIO_START_URL there, the portfolio tests do not run. See
// README.md.
const serverPort = Number(process.env.E2E_PORT) || 5106;
const accountsServerPort = serverPort + 100;
const portfolioServerPort = serverPort + 200;
const isBuild = Boolean(process.env.E2E_USE_BUILD);
const repoRoot = path.join(__dirname, '..', '..');

const appBaseURL =
  process.env.E2E_START_URL ?? `http://127.0.0.1:${serverPort}`;
const accountsBaseURL = process.env.E2E_START_URL
  ? process.env.E2E_ACCOUNTS_START_URL
  : `http://127.0.0.1:${accountsServerPort}`;
const portfolioBaseURL = process.env.E2E_START_URL
  ? process.env.E2E_PORTFOLIO_START_URL
  : `http://127.0.0.1:${portfolioServerPort}`;
const PORTFOLIO_TESTS =
  /(portfolio(\.mobile)?|watchlists|trade-orders)\.test\.ts$/;

function syncServer(
  port: number,
  {
    buildFirst,
    financial = false,
  }: { buildFirst: boolean; financial?: boolean },
) {
  const start = 'node packages/desktop-client/e2e/server/start-server.mjs';
  return {
    cwd: repoRoot,
    command: buildFirst
      ? `yarn workspace @actual-app/sync-server build && ${start}`
      : start,
    env: {
      E2E_SERVER_PORT: String(port),
      E2E_SERVER_DEV: isBuild ? '0' : '1',
      E2E_SERVER_FINANCIAL: financial ? '1' : '0',
    },
    url: `http://127.0.0.1:${port}/health`,
    // A server left from another run is already claimed.
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 10_000 },
    stdout: 'ignore' as const,
    stderr: 'pipe' as const,
    timeout: 180_000,
  };
}

const webServers = process.env.E2E_START_URL
  ? undefined
  : [
      // Without a prebuilt bundle, the servers proxy the app from Vite.
      ...(isBuild
        ? []
        : [
            {
              cwd: repoRoot,
              command: 'yarn start',
              url: 'http://localhost:3001',
              reuseExistingServer: !process.env.CI,
              stdout: 'ignore' as const,
              stderr: 'pipe' as const,
              ignoreHTTPSErrors: true,
              timeout: 120_000,
            },
          ]),
      // CI builds the sync server once, beside the web bundle.
      syncServer(serverPort, { buildFirst: !isBuild }),
      syncServer(accountsServerPort, { buildFirst: false }),
      syncServer(portfolioServerPort, { buildFirst: false, financial: true }),
    ];

export default defineConfig({
  timeout: 60000, // 60 seconds
  retries: 1,
  fullyParallel: true,
  // GitHub-hosted runners have 2 cores, shared with the two sync servers.
  workers: Number(process.env.E2E_WORKERS) || (process.env.CI ? 2 : undefined),
  testDir: 'e2e/',
  // Snapshots keep the browser in their name, as before the suite had
  // projects; the default would put the project's name there instead.
  snapshotPathTemplate:
    '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}-chromium{-snapshotSuffix}{ext}',
  globalSetup: './e2e/global-setup.ts',
  reporter: process.env.CI
    ? [['blob'], ['list'], ['junit', { outputFile: 'test-results/junit.xml' }]]
    : [['html', { open: 'never' }]],
  use: {
    userAgent: 'playwright',
    screenshot: 'only-on-failure',
    browserName: 'chromium',
    trace: 'on-first-retry',
    ignoreHTTPSErrors: true,
  },
  expect: {
    // Default expect timeout (5s) is too tight for initial render of the
    // budget page in the production bundle under CI CPU contention —
    // the budget-table testid lives inside AutoSizer, which returns null
    // until layout provides width/height, and that can take >5s. Bumping
    // to 10s lets those assertions settle without per-test overrides.
    timeout: 10_000,
    // `threshold` is pixelmatch's per-pixel YIQ-delta cutoff — a pixel
    // counts toward `maxDiffPixels` only if its delta exceeds
    // 35215 * threshold². Playwright's 0.2 default lets faint color
    // overlays (e.g. rgba(…, .15) row striping) slip through with 0
    // reported diff pixels; 0.05 catches them while staying above
    // anti-aliasing noise.
    toHaveScreenshot: { maxDiffPixels: 5, threshold: 0.05 },
  },
  projects: [
    {
      name: 'accounts',
      testMatch: /accounts-auth\.test\.ts$/,
      // A retry would find the server already claimed.
      retries: 0,
      use: { baseURL: accountsBaseURL },
    },
    {
      name: 'app',
      testIgnore: [/accounts-auth\.test\.ts$/, PORTFOLIO_TESTS],
      use: { baseURL: appBaseURL },
    },
    ...(portfolioBaseURL
      ? [
          {
            name: 'portfolio',
            testMatch: PORTFOLIO_TESTS,
            use: { baseURL: portfolioBaseURL },
          },
        ]
      : []),
    // Prints how long pages take; it is asked for, never part of the suite.
    ...(process.env.E2E_SPEED
      ? [
          {
            name: 'speed',
            testMatch: /\.speed\.ts$/,
            retries: 0,
            use: { baseURL: appBaseURL },
          },
        ]
      : []),
  ],
  webServer: webServers,
});
