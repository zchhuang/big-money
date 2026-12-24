import fs, { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';

import { bootstrap, getAccountDb } from './account-db';
import {
  createAlertDelivery,
  createAlertSettings,
  createAlertsRouter,
  createAlertStore,
  createDeliveryRouter,
  enqueueDelivery,
  enqueueEvaluation,
} from './alerts/index';
import { alertsVaultKey } from './alerts/vault-key';
import * as accountApp from './app-account';
import * as corsApp from './app-cors-proxy';
import * as secretApp from './app-secrets';
import * as syncApp from './app-sync';
import {
  backupSetupChanged,
  marketDataKeyChanged,
  plaidRuntimeForJobs,
  startBackgroundJobs as startBackgroundJobsFor,
} from './background-jobs';
import { backupStatusHealth } from './backups/health';
import { createBackupsRouter } from './backups/router';
import { backupJobDepsFromEnv, currentBackupSetup } from './backups/runtime';
import { createEquity, createEquityRouter } from './equity/index';
import { allowsFixtureData, createFinancialRouter } from './financial/router';
import { createFinancialStore } from './financial/store';
import { createInference, createInferenceRouter } from './inference/index';
import {
  getServerJobs,
  serverJobsHealth,
  stopServerJobs,
} from './jobs/runtime';
import { config } from './load-config';
import { logUnexpected } from './logging/errors';
import { logRequests } from './logging/http';
import { log } from './logging/logger';
import { createMarketDataRouter } from './market-data/index';
import { getMarketDataRuntime } from './market-data/server';
import { readPlaidConfig } from './plaid/config';
import {
  handlers as plaidHandlers,
  webhookHandlers as plaidWebhookHandlers,
} from './plaid/router';
import { plaidConnectionCheck } from './plaid/store';
import { readEncryptionKey } from './plaid/user-ownership-migration';
import { createVault } from './plaid/vault';
import { sealWaitingSecrets } from './profiles/secrets';
import {
  createTradeOrders,
  createTradeOrdersRouter,
} from './trade-orders/index';
import { errorMiddleware } from './util/middlewares';
import { isRateLimited } from './util/rate-limit';
import { createWatchlists, createWatchlistsRouter } from './watchlists/index';

const app = express();

process.on('unhandledRejection', reason => {
  logUnexpected('rejection', reason);
});

app.disable('x-powered-by');
app.use(cors());
app.set('trust proxy', config.get('trustedProxies'));
// First, so that a request refused by anything below is logged too.
app.use(logRequests);
if (isRateLimited(process.env)) {
  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: 500,
      legacyHeaders: false,
      standardHeaders: true,
    }),
  );
}

// Plaid verifies the signature against the exact raw request bytes.
app.use('/plaid/webhook', plaidWebhookHandlers);

app.use(express.json({ limit: `${config.get('upload.fileSizeLimitMB')}mb` }));

app.use(
  express.raw({
    type: 'application/actual-sync',
    limit: `${config.get('upload.fileSizeSyncLimitMB')}mb`,
  }),
);

app.use(
  express.raw({
    type: 'application/encrypted-file',
    limit: `${config.get('upload.syncEncryptedFileSizeLimitMB')}mb`,
  }),
);

app.use('/sync', syncApp.handlers);
app.use('/account', accountApp.handlers);
app.use('/secret', secretApp.handlers);
app.use('/plaid', plaidHandlers);
// The server owner's backup settings (W8.2 M2.1), whatever the environment:
// with BACKUP=off they say so, and the switch is locked.
app.use(
  '/backups',
  createBackupsRouter({
    accountDb: () => getAccountDb().db,
    setup: () => currentBackupSetup(getAccountDb().db),
    offsite: () => Boolean(backups?.offsite),
    onChanged: backupSetupChanged,
  }),
);
// Financial records are sealed with the Plaid encryption key, so the financial
// API is available exactly when Plaid is configured.
app.use(
  '/financial',
  createFinancialRouter(
    profileId => {
      const store = openFinancialStore(profileId);
      if (!store) return null;
      // Equity entered by hand is sent again when its batch changed (an
      // edit, or a new day of vesting), so every read sees today's.
      openEquity(profileId, store)?.refresh();
      return store;
    },
    { fixtureData: allowsFixtureData() },
  ),
);
// Equity entered by hand (stock plans held at Carta), sealed with the same
// key as the financial records it feeds.
app.use(
  '/equity',
  createEquityRouter(profileId => {
    const store = openFinancialStore(profileId);
    return store ? openEquity(profileId, store) : null;
  }),
);

function openFinancialStore(profileId: string) {
  const plaid = readPlaidConfig();
  return plaid
    ? createFinancialStore(
        getAccountDb().db,
        createVault(plaid.encryptionKey),
        profileId,
        {
          isConnected: plaidConnectionCheck(getAccountDb().db, profileId),
        },
      )
    : null;
}
function openEquity(
  profileId: string,
  store: NonNullable<ReturnType<typeof openFinancialStore>>,
) {
  const plaid = readPlaidConfig();
  return plaid
    ? createEquity(
        getAccountDb().db,
        createVault(plaid.encryptionKey),
        profileId,
        store,
      )
    : null;
}

function openAlertDelivery(profileId: string) {
  const vaultKey = alertsVaultKey();
  if (!vaultKey) return null;
  return createAlertDelivery(
    getAccountDb().db,
    createVault(vaultKey),
    profileId,
    {
      enqueue: (channelId, runAt) =>
        enqueueDelivery(getServerJobs(), profileId, channelId, runAt),
      onChannelGone: () => enqueueEvaluation(getServerJobs(), profileId),
    },
  );
}
// Sealed with the vault key, Plaid or not (backup alerts need no bank).
function openAlerts(profileId: string) {
  const vaultKey = alertsVaultKey();
  return vaultKey
    ? createAlertStore(getAccountDb().db, createVault(vaultKey), profileId)
    : null;
}

// A person's phones (W10 M3), on exactly when the inbox is.
app.use('/alerts', createDeliveryRouter(openAlertDelivery));

// Alerts are sealed with the server's vault key, so the inbox is on exactly
// when it is set (with or without Plaid: backup alerts need no bank); without
// it the list is empty.
app.use(
  '/alerts',
  createAlertsRouter(
    openAlerts,
    Date.now,
    // Settings too: how a person is reached (phones, quiet hours) needs no
    // bank. Without Plaid there are just no accounts to set a limit on.
    profileId => {
      const vaultKey = alertsVaultKey();
      if (!vaultKey) return null;
      const db = getAccountDb().db;
      const vault = createVault(vaultKey);
      return createAlertSettings(db, vault, profileId, () =>
        createFinancialStore(db, vault, profileId).accounts(),
      );
    },
    profileId => enqueueEvaluation(getServerJobs(), profileId),
    (profileId, surfaced) => {
      const alerts = openAlerts(profileId);
      if (!alerts) return;
      openAlertDelivery(profileId)?.fanOut(alerts.occurrences(surfaced));
    },
  ),
);

// AI models (W11), off until a person turns them on for their profile. Their
// key is sealed with the server's vault key, so without it there is nothing
// to set up; no bank is needed.
app.use(
  '/inference',
  createInferenceRouter(caller => {
    const vaultKey = alertsVaultKey();
    if (!vaultKey) return null;
    const { db } = getAccountDb();
    return createInference(
      db,
      vaultKey,
      caller,
      createFinancialStore(db, createVault(vaultKey), caller.profileId),
    );
  }),
);

// Public market data (W5.8): any US stock, ETF or mutual fund, with each
// profile's own provider key, sealed with the server's key. No bank needed.
app.use(
  '/market-data',
  createMarketDataRouter({
    runtime: getMarketDataRuntime,
    onTiingoKeyChanged: marketDataKeyChanged,
  }),
);

// Watchlists (W5): tickers a person follows, with their notes and targets,
// sealed with the server's vault key and owned by the profile. No bank is
// needed; prices come from market data, and holdings from the portfolio.
app.use(
  '/watchlists',
  createWatchlistsRouter(profileId => {
    const vaultKey = alertsVaultKey();
    return vaultKey
      ? createWatchlists(getAccountDb().db, createVault(vaultKey), profileId)
      : null;
  }),
);

// The trade log (W5): orders a person placed at their broker, logged by
// hand, sealed with the server's vault key and owned by the profile. Big
// Money never places an order.
app.use(
  '/trade-orders',
  createTradeOrdersRouter(profileId => {
    const vaultKey = alertsVaultKey();
    return vaultKey
      ? createTradeOrders(getAccountDb().db, createVault(vaultKey), profileId)
      : null;
  }),
);

if (config.get('corsProxy.enabled')) {
  app.use('/cors-proxy', corsApp.handlers);
}

// Big Money: Actual's user directory (/admin) and OpenID login (/openid) are
// not mounted. Accounts sign up for themselves and own their own data; see
// docs/big-money/USER_ACCOUNTS.md.

app.get('/mode', (req, res) => {
  res.send(config.get('mode'));
});

app.get('/info', (_req, res) => {
  function findPackageJson(startDir: string) {
    // find the nearest package.json file while traversing up the directory tree
    let currentPath = startDir;
    let directoriesSearched = 0;
    const pathRoot = resolve(currentPath, '/');
    try {
      while (currentPath !== pathRoot && directoriesSearched < 5) {
        const packageJsonPath = resolve(currentPath, 'package.json');
        if (fs.existsSync(packageJsonPath)) {
          const packageJson = JSON.parse(
            readFileSync(packageJsonPath, 'utf-8'),
          );

          if (packageJson.name === '@actual-app/sync-server') {
            return packageJson;
          }
        }

        currentPath = resolve(join(currentPath, '..')); // Move up one directory
        directoriesSearched++;
      }
    } catch (error) {
      console.error('Error while searching for package.json:', error);
    }

    return null;
  }

  const dirname = resolve(fileURLToPath(import.meta.url), '../');
  const packageJson = findPackageJson(dirname);

  res.status(200).json({
    build: {
      name: packageJson?.name,
      description: packageJson?.description,
      version: packageJson?.version,
    },
  });
});

app.get('/health', (_req, res) => {
  const jobs = serverJobsHealth();
  const serverJobs = getServerJobs();
  const backupsHealth = backupStatusHealth(
    backups?.setup?.() ?? null,
    serverJobs,
    backups?.offsite ? (backups.offsiteReport ?? null) : null,
  );
  res.status(200).json({
    status: 'UP',
    ...(jobs ? { jobs } : {}),
    // Times and flags only: this route is unauthenticated. Left out while
    // backups are off.
    ...(backupsHealth ? { backups: backupsHealth } : {}),
  });
});

app.get('/metrics', (_req, res) => {
  res.status(200).json({
    mem: process.memoryUsage(),
    uptime: process.uptime(),
  });
});

// The web frontend.
// Dev mode proxies to Vite, which injects inline preamble scripts and uses
// a websocket for HMR. Loosen script-src and connect-src accordingly.
// `'unsafe-eval'` is required at runtime for the Electron app, so it is
// kept in both branches.
const isDev = process.env.NODE_ENV === 'development';
const scriptSrc = isDev
  ? "'self' 'unsafe-inline' 'unsafe-eval' blob:"
  : "'self' 'unsafe-eval' blob:";
const connectSrc = isDev ? "'self' ws: wss: http: https:" : 'http: https:';
const csp = [
  "default-src 'self' blob:",
  "img-src 'self' blob: data:",
  `script-src ${scriptSrc}`,
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  `connect-src ${connectSrc}`,
].join('; ');

app.use((req, res, next) => {
  res.set('Cross-Origin-Opener-Policy', 'same-origin');
  res.set('Cross-Origin-Embedder-Policy', 'require-corp');
  res.set('Content-Security-Policy', csp);
  // Sign up can be opened with an invite code in its URL; keep that URL out
  // of the Referer header of anything the page loads or links to.
  res.set('Referrer-Policy', 'no-referrer');
  next();
});
if (isDev) {
  console.log(
    'Running in development mode - Proxying frontend routes to React Dev Server',
  );

  // Imported within Dev block to allow dev dependency in package.json (reduces package size in production)
  const httpProxyMiddleware = await import('http-proxy-middleware');

  app.use(
    httpProxyMiddleware.createProxyMiddleware({
      target: 'http://localhost:3001',
      changeOrigin: true,
      ws: true,
    }),
  );
} else {
  console.log('Running in production mode - Serving static React app');

  app.use(express.static(config.get('webRoot'), { index: false }));
  app.get('/{*splat}', (req, res) =>
    res.sendFile('index.html', { root: config.get('webRoot') }),
  );
}

// Last: without it Express writes an error's text, which can quote a request,
// to standard error.
app.use(errorMiddleware);

// Exported for route-level tests.
export { app };

export function parseHTTPSConfig(value: string) {
  if (value.startsWith('-----BEGIN')) {
    // Values passed via environment variables may escape newlines as `\n`.
    // Restore them so the PEM data is valid.
    return value.replace(/\\n/g, '\n');
  }
  return fs.readFileSync(value);
}

// Background jobs run only when a module registered a job type. Only then does
// the server take over SIGTERM and SIGINT, to hand running jobs back first.
// It then raises the signal again, so the process still ends by that signal
// as stock Actual does (exit status 143 or 130, not 0).
// Backups (W8.2) are on unless BACKUP=off (M2.1).
const backups = backupJobDepsFromEnv(() => getAccountDb().db);

function startBackgroundJobs() {
  const jobs = startBackgroundJobsFor(
    getAccountDb().db,
    plaidRuntimeForJobs(),
    backups,
  );
  if (!jobs) return;
  let stopping = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    if (signal === 'SIGTERM' || signal === 'SIGINT') {
      log.info('server.stop', { signal });
    }
    void stopServerJobs(10_000).finally(() => {
      process.removeListener('SIGTERM', shutdown);
      process.removeListener('SIGINT', shutdown);
      process.kill(process.pid, signal);
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

function sendServerStartedMessage(port: number, start: number) {
  // Signify to any parent process that the server has started. Used in electron desktop app
  // oxlint-disable-next-line typescript/ban-ts-comment
  // @ts-ignore-error electron types
  process.parentPort?.postMessage({ type: 'server-started' });
  console.log(
    'Listening on ' + config.get('hostname') + ':' + config.get('port') + '...',
  );
  log.info('server.ready', {
    port,
    ms: Math.round(performance.now() - start),
  });
}

function logFeatures() {
  let plaid: 'off' | 'sandbox' | 'production' | 'invalid';
  try {
    plaid = readPlaidConfig()?.environment ?? 'off';
  } catch {
    plaid = 'invalid';
  }
  log.info('server.features', {
    plaid,
    backups: backups?.setup?.().state ?? (backups ? 'on' : 'off'),
    offsite: backups?.offsite ? 'on' : 'off',
  });
}

export async function run() {
  const start = performance.now();
  const portVal = config.get('port');
  const port = typeof portVal === 'string' ? parseInt(portVal) : portVal;
  const hostname = config.get('hostname');
  const openIdConfig = config?.getProperties()?.openId;
  if (
    openIdConfig?.discoveryURL ||
    openIdConfig?.issuer?.authorization_endpoint
  ) {
    console.log('OpenID configuration found. Preparing server to use it');
    try {
      const result = await bootstrap({ openId: openIdConfig }, true);
      if ('error' in result && result.error) {
        console.log(result.error);
      } else {
        console.log('OpenID configured!');
      }
    } catch (err) {
      console.error(err);
    }
  }

  // Connector secrets the upgrade held without the key are sealed once it is
  // set (PROFILES.md, Connector secrets).
  const { waitingForKey, wrongKey } = sealWaitingSecrets(
    getAccountDb().db,
    readEncryptionKey(),
  );
  if (wrongKey) {
    console.error(
      `PLAID_ENCRYPTION_KEY does not open data this server already sealed; ${waitingForKey} bank connector secrets keep waiting for the right key`,
    );
  } else if (waitingForKey > 0) {
    console.warn(
      `${waitingForKey} connector secrets wait for PLAID_ENCRYPTION_KEY; set it to use them`,
    );
  }

  logFeatures();
  startBackgroundJobs();

  if (config.get('https.key') && config.get('https.cert')) {
    const https = await import('node:https');
    const httpsOptions = {
      ...config.get('https'),
      key: parseHTTPSConfig(config.get('https.key')),
      cert: parseHTTPSConfig(config.get('https.cert')),
    };
    https.createServer(httpsOptions, app).listen(port, hostname, () => {
      sendServerStartedMessage(Number(port), start);
    });
  } else {
    app.listen(port, hostname, error => {
      // Express hands over a failure here, such as a port in use. Nothing is
      // listening then, so the server must not stay up as if it were.
      if (error) throw error;
      sendServerStartedMessage(Number(port), start);
    });
  }
}
