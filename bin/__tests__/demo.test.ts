import { execFileSync, spawn } from 'node:child_process';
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
import { dirname, isAbsolute, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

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

  it.each([
    ['preparation', 'SIGTERM'],
    ['startup', 'SIGTERM'],
    ['preparation', 'SIGHUP'],
    ['startup', 'SIGINT'],
  ])(
    'rejects an interruption during %s from %s without opening a browser',
    async (stage, interrupt) => {
      const root = mkdtempSync(join(tmpdir(), 'demo-test-'));
      const entry = join(root, 'packages/sync-server/build/app.js');
      const { server, port } = await reservePort();
      server.close();
      await once(server, 'close');
      try {
        mkdirSync(dirname(entry), { recursive: true });
        writeFileSync(
          entry,
          `
          console.error('starting');
          setTimeout(() => console.log('Listening on 127.0.0.1:${port}...'), 500);
        `,
        );
        // Emit inside the disposable process. On Windows kill('SIGTERM')
        // terminates a process without letting its signal handlers run.
        const launcher = pathToFileURL(
          join(import.meta.dirname, '../demo-server.mts'),
        );
        const child = spawn(
          process.execPath,
          [
            '--input-type=module',
            '-e',
            `
          import { runDemo } from ${JSON.stringify(launcher.href)};
          process.stdin.once('data', () => process.emit('${interrupt}', '${interrupt}'));
          await runDemo(async web => {
            console.log(web);
            if ('${stage}' === 'preparation') {
              console.error('preparing');
              await new Promise(resolve => setTimeout(resolve, 500));
            }
            return { root: process.cwd(), showDemo: async () => console.log('opened') };
          }, true, ${port});
        `,
          ],
          { cwd: root },
        );
        let output = '';
        let interrupted = false;
        child.stdout.on('data', chunk => {
          output += chunk;
        });
        child.stderr.on('data', chunk => {
          if (
            !interrupted &&
            String(chunk).includes(
              stage === 'preparation' ? 'preparing' : 'starting',
            )
          ) {
            interrupted = true;
            child.stdin.end('stop');
          }
        });
        const [code] = await once(child, 'close');
        expect(interrupted).toBe(true);
        expect(code).toBe(1);
        expect(output).not.toContain('opened');
        expect(output.trim()).toMatch(/big-money-demo-/);
        expect(existsSync(dirname(output.trim()))).toBe(false);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
  );

  it('fails if the server exits while the window is open', async () => {
    const root = mkdtempSync(join(tmpdir(), 'demo-test-'));
    const entry = join(root, 'packages/sync-server/build/app.js');
    const { server, port } = await reservePort();
    server.close();
    await once(server, 'close');
    let data = '';
    try {
      mkdirSync(dirname(entry), { recursive: true });
      writeFileSync(
        entry,
        `
        require('node:http').createServer((req, res) => {
          res.end('closing', () => process.exit(1));
        }).listen(${port}, '127.0.0.1', () => {
          console.log('Listening on 127.0.0.1:${port}...');
        });
      `,
      );
      await expect(
        runDemo(
          async web => {
            data = dirname(web);
            return {
              root,
              showDemo: async (url, _smoke, signal) => {
                const closed = once(signal, 'abort');
                await fetch(url);
                await closed;
              },
            };
          },
          false,
          port,
        ),
      ).rejects.toThrow('Demo server stopped unexpectedly');
      expect(existsSync(data)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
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
      const temp = join(root, 'untracked');
      mkdirSync(temp);
      for (const key of ['TMPDIR', 'TEMP', 'TMP']) {
        vi.stubEnv(key, relative(process.cwd(), temp));
      }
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
          async (webRoot, _signal, buildEnv) => {
            data = dirname(webRoot);
            // Yarn must be able to write to the caller's temp directory even
            // when the relative directory does not exist in the checkout.
            const built = execFileSync(
              process.execPath,
              [
                '-e',
                "process.stdout.write(require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'build-')))",
              ],
              { cwd: root, env: buildEnv, encoding: 'utf8' },
            );
            expect(dirname(built)).toBe(temp);
            expect(isAbsolute(webRoot)).toBe(true);
            return {
              root,
              showDemo: async url => {
                const settings = await (await fetch(url)).json();
                expect(settings).toEqual({
                  config: join(data, 'config.json'),
                  users: join(data, 'user-files'),
                  web: webRoot,
                  sandbox: 'sandbox',
                  inheritedSecrets: false,
                });
                throw new Error('browser unavailable');
              },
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
