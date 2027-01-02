import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  root: string,
  prepare: (webRoot: string) => Promise<ShowDemo>,
  smoke: boolean,
  port = 5007,
) {
  // Fail before installing anything if the test port is already occupied.
  const probe = createServer();
  probe.listen(port, host);
  await once(probe, 'listening');
  probe.close();
  await once(probe, 'close');

  const dir = await mkdtemp(join(tmpdir(), 'big-money-demo-'));
  const abort = new AbortController();
  const stop = () => abort.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const env = demoEnvironment(dir, port);
    const showDemo = await prepare(env.ACTUAL_WEB_ROOT);
    if (abort.signal.aborted) return;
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
    server.once('close', stop);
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
        closed.then(() => {
          throw new Error(`Demo server could not start. Check port ${port}.`);
        }),
        once(timeout, 'abort').then(() => {
          throw new Error('Demo server timed out.');
        }),
      ]);
      await showDemo(`http://${host}:${port}`, smoke, abort.signal);
    } finally {
      lines.close();
      server.kill();
      await closed;
    }
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
