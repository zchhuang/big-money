import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const host = '127.0.0.1';

// No inherited server folders, config, bank credentials or backup targets.
function demoEnvironment(dir: string, port: number) {
  return {
    NODE_ENV: 'test',
    ACTUAL_CONFIG_PATH: join(dir, 'config.json'),
    ACTUAL_HOSTNAME: host,
    ACTUAL_PORT: String(port),
    ACTUAL_DATA_DIR: dir,
    ACTUAL_SERVER_FILES: join(dir, 'server-files'),
    ACTUAL_USER_FILES: join(dir, 'user-files'),
    ACTUAL_WEB_ROOT: join(dir, 'web'),
    BACKUP: 'off',
    // Match the portfolio e2e server. The store needs a key, but no bank.
    PLAID_ENABLED: 'true',
    PLAID_ENV: 'sandbox',
    PLAID_CLIENT_ID: 'demo-no-plaid',
    PLAID_SECRET: 'demo-no-plaid',
    PLAID_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    MARKET_DATA_FIXTURE: '1',
  };
}

type ShowDemo = (
  url: string,
  smoke: boolean,
  signal: AbortSignal,
) => Promise<void>;

export async function runDemo(
  prepare: (
    webRoot: string,
    signal: AbortSignal,
    buildEnv: NodeJS.ProcessEnv,
  ) => Promise<{ root: string; showDemo: ShowDemo }>,
  smoke: boolean,
  port = 5007,
) {
  // Fail before installing anything if the test port is already occupied.
  const probe = createServer();
  probe.listen(port, host);
  await once(probe, 'listening');
  probe.close();
  await once(probe, 'close');

  const temp = resolve(tmpdir());
  const dir = await mkdtemp(join(temp, 'big-money-demo-'));
  const abort = new AbortController();
  const stop = () => abort.abort();
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  for (const signal of signals) process.on(signal, stop);
  try {
    const env = demoEnvironment(dir, port);
    // Preparation changes cwd. Resolve the caller's temp path once for
    // Node, Yarn and native dependency builds on every platform.
    const buildEnv = { ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp };
    const { root, showDemo } = await prepare(
      env.ACTUAL_WEB_ROOT,
      abort.signal,
      buildEnv,
    );
    abort.signal.throwIfAborted();
    const server = spawn(
      process.execPath,
      [join(root, 'packages/sync-server/build/app.js')],
      {
        cwd: dir,
        env,
        stdio: ['ignore', 'pipe', 'inherit'],
      },
    );
    const closed = once(server, 'close');
    const lines = createInterface({ input: server.stdout });
    try {
      // A request to /health could succeed against someone else's server.
      // Wait for our own process to confirm it bound the loopback port.
      const ready = new Promise<void>(resolve => {
        lines.on('line', line => {
          if (line === `Listening on ${host}:${port}...`) resolve();
        });
      });
      const timeout = AbortSignal.timeout(60_000);
      await Promise.race([
        ready,
        once(abort.signal, 'abort').then(() => abort.signal.throwIfAborted()),
        closed.then(() => {
          throw new Error(`Demo server could not start. Check port ${port}.`);
        }),
        once(timeout, 'abort').then(() => {
          throw new Error('Demo server timed out.');
        }),
      ]);
      abort.signal.throwIfAborted();
      // A crash also closes the window. Keep that separate from the user
      // closing it or stopping an interactive session.
      const onExit = () =>
        abort.abort(new Error('Demo server stopped unexpectedly.'));
      server.once('close', onExit);
      try {
        await showDemo(`http://${host}:${port}`, smoke, abort.signal);
        if (smoke || abort.signal.reason?.name !== 'AbortError') {
          abort.signal.throwIfAborted();
        }
      } finally {
        server.off('close', onExit);
      }
    } finally {
      lines.close();
      server.kill();
      await closed;
    }
  } finally {
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    } finally {
      for (const signal of signals) process.off(signal, stop);
    }
  }
}
