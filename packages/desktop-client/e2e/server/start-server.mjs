#!/usr/bin/env node
// Starts a Big Money sync server for one Playwright run, on a data directory
// of its own that is removed when the server stops. Playwright's webServer
// runs this (see playwright.config.ts) and stops it with SIGTERM.
//
//   E2E_SERVER_PORT  port to listen on (required)
//   E2E_SERVER_DEV   1: development mode, proxying the web app from Vite on
//                    port 3001; otherwise serve packages/desktop-client/build
//   E2E_SERVER_HOSTNAME  address to listen on (default 127.0.0.1); a VRT run
//                    in docker on macOS needs the machine's LAN address
//   E2E_SERVER_FINANCIAL  1: turn the financial store on, with invented Plaid
//                    credentials and a key made for this run, so the portfolio
//                    tests can load fixture data. Nothing is ever sent to
//                    Plaid: the run makes no connections. The demo's
//                    invented prices stand in for Tiingo
//                    (MARKET_DATA_FIXTURE), so its charts need no key either.
//   ACTUAL_HTTPS_KEY, ACTUAL_HTTPS_CERT  passed through, for HTTPS
//
// The server must already be built (packages/sync-server/build/app.js); the
// config builds it first for local runs.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..', '..');
const serverEntry = path.join(
  repoRoot,
  'packages',
  'sync-server',
  'build',
  'app.js',
);
const webRoot = path.join(repoRoot, 'packages', 'desktop-client', 'build');

const port = process.env.E2E_SERVER_PORT;
if (!port) {
  console.error('E2E_SERVER_PORT is not set');
  process.exit(1);
}
if (!fs.existsSync(serverEntry)) {
  console.error(`No sync server build at ${serverEntry}`);
  process.exit(1);
}

const DATA_DIR_PREFIX = 'big-money-e2e-';
const OWNER_PID_FILE = 'wrapper.pid';

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

// A run that was killed (SIGKILL) could not remove its data: remove the data
// of any run whose wrapper is gone. Other runs' data stays, and so does data
// this user may not remove (another user's run on a shared temp folder).
for (const name of fs.readdirSync(os.tmpdir())) {
  if (!name.startsWith(DATA_DIR_PREFIX)) continue;
  const dir = path.join(os.tmpdir(), name);
  let pid = NaN;
  try {
    pid = Number(fs.readFileSync(path.join(dir, OWNER_PID_FILE), 'utf8'));
  } catch {
    // No pid file yet: a run that is starting; leave it.
    continue;
  }
  if (isRunning(pid)) continue;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (error) {
    console.warn(`Left stale e2e data at ${dir}: ${error.code ?? error}`);
  }
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), DATA_DIR_PREFIX));
fs.writeFileSync(path.join(dataDir, OWNER_PID_FILE), String(process.pid));
let removed = false;
function removeDataDir() {
  if (removed) return;
  removed = true;
  fs.rmSync(dataDir, { recursive: true, force: true });
}

const isDev = process.env.E2E_SERVER_DEV === '1';
const financial =
  process.env.E2E_SERVER_FINANCIAL === '1'
    ? {
        PLAID_ENABLED: 'true',
        PLAID_ENV: 'sandbox',
        PLAID_CLIENT_ID: 'e2e-no-plaid',
        PLAID_SECRET: 'e2e-no-plaid',
        PLAID_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
        MARKET_DATA_FIXTURE: '1',
      }
    : { PLAID_ENABLED: '', MARKET_DATA_FIXTURE: '' };
// NODE_ENV test is what lets the test-only rate-limit switch below work; no
// deployment runs with it. Dev mode needs development, to proxy Vite, and
// keeps the failed sign-in limit, which a run of up to 4 workers stays under.
const server = spawn(process.execPath, [serverEntry], {
  cwd: path.dirname(serverEntry),
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: isDev ? 'development' : 'test',
    ACTUAL_PORT: port,
    ACTUAL_HOSTNAME: process.env.E2E_SERVER_HOSTNAME ?? '127.0.0.1',
    ACTUAL_DATA_DIR: dataDir,
    ACTUAL_SERVER_FILES: path.join(dataDir, 'server-files'),
    ACTUAL_USER_FILES: path.join(dataDir, 'user-files'),
    ACTUAL_WEB_ROOT: webRoot,
    // Many Playwright workers share one client address.
    BIG_MONEY_TEST_ONLY_DISABLE_RATE_LIMIT: '1',
    // A run never talks to Plaid; see E2E_SERVER_FINANCIAL.
    PLAID_CLIENT_ID: '',
    PLAID_SECRET: '',
    PLAID_ENCRYPTION_KEY: '',
    ...financial,
  },
});

server.on('exit', (code, signal) => {
  removeDataDir();
  process.exit(code ?? (signal ? 1 : 0));
});

for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  process.on(signal, () => {
    // The server exits on its own signal; the data goes on its exit.
    if (server.exitCode === null && server.signalCode === null) {
      server.kill(signal);
    } else {
      removeDataDir();
      process.exit(0);
    }
  });
}
process.on('exit', removeDataDir);
