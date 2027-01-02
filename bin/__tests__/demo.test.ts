import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { runDemo } from '../demo-server.mts';

async function reservePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP');
  return { server, port: address.port };
}

describe('local demo launcher', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses an existing listener before installing or creating any account', async () => {
    const { server, port } = await reservePort();
    try {
      await expect(
        runDemo(
          '.',
          async () => {
            throw new Error('started installation');
          },
          true,
          port,
        ),
      ).rejects.toMatchObject({ code: 'EADDRINUSE' });
      expect(server.listening).toBe(true);
    } finally {
      server.close();
    }
  });

  it('isolates server settings and cleans up the private directory after a browser failure', async () => {
    const root = mkdtempSync(join(tmpdir(), 'demo-test-'));
    const entry = join(root, 'packages/sync-server/build/app.js');
    const { server, port } = await reservePort();
    server.close();
    await once(server, 'close');
    let data = '';
    try {
      vi.stubEnv('ACTUAL_CONFIG_PATH', join(root, 'personal.json'));
      vi.stubEnv('ACTUAL_USER_FILES', root);
      vi.stubEnv('PLAID_SECRET', 'outside-demo');
      vi.stubEnv('ACTUAL_OPENID_CLIENT_SECRET_FILE', 'private');
      mkdirSync(dirname(entry), { recursive: true });
      writeFileSync(
        entry,
        `
        const env = process.env;
        require('node:http').createServer((req, res) => {
          res.end(JSON.stringify({
            config: env.ACTUAL_CONFIG_PATH,
            users: env.ACTUAL_USER_FILES,
            web: env.ACTUAL_WEB_ROOT,
            sandbox: env.PLAID_ENV,
            inheritedSecrets: env.PLAID_SECRET === 'outside-demo' || Boolean(env.ACTUAL_OPENID_CLIENT_SECRET_FILE)
          }));
        }).listen(Number(env.ACTUAL_PORT), env.ACTUAL_HOSTNAME, () => {
          console.log('Listening on ' + env.ACTUAL_HOSTNAME + ':' + env.ACTUAL_PORT + '...');
        });
      `,
      );
      await expect(
        runDemo(
          root,
          async webRoot => {
            data = dirname(webRoot);
            return async url => {
              const settings = await (await fetch(url)).json();
              expect(settings).toEqual({
                config: join(data, 'config.json'),
                users: join(data, 'user-files'),
                web: webRoot,
                sandbox: 'sandbox',
                inheritedSecrets: false,
              });
              throw new Error('browser unavailable');
            };
          },
          true,
          port,
        ),
      ).rejects.toThrow('browser unavailable');
      expect(existsSync(data)).toBe(false);
      expect(existsSync(entry)).toBe(true);
      await expect(fetch(`http://127.0.0.1:${port}`)).rejects.toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
