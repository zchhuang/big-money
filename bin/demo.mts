#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { runDemo } from './demo-server.mts';

const root = resolve(import.meta.dirname, '..');
const yarn = /^yarnPath:\s*(.+)$/m.exec(
  readFileSync(resolve(root, '.yarnrc.yml'), 'utf8'),
)?.[1];
if (!yarn) throw new Error('No pinned Yarn release in .yarnrc.yml');

try {
  await runDemo(
    root,
    async (webRoot, signal) => {
      const run = async (args: string[], env: NodeJS.ProcessEnv = {}) => {
        signal.throwIfAborted();
        const child = spawn(process.execPath, [yarn, ...args], {
          cwd: root,
          stdio: 'inherit',
          env: { ...process.env, ...env },
        });
        const cancel = () => {
          child.kill();
        };
        signal.addEventListener('abort', cancel, { once: true });
        try {
          const [code] = await once(child, 'close');
          signal.throwIfAborted();
          if (code !== 0) {
            throw new Error(`Yarn ${args[0]} failed (exit ${code}).`);
          }
        } finally {
          signal.removeEventListener('abort', cancel);
        }
      };

      console.log('Setting up a temporary demo. Use invented data only.');
      await run(['install', '--immutable']);
      await run([
        'workspace',
        '@actual-app/web',
        'playwright',
        'install',
        'chromium',
        '--no-shell',
      ]);
      await run(['build:plugins-service']);
      await run(['workspace', '@actual-app/sync-server', 'build']);
      // Keep the fixture-enabled bundle separate from production builds.
      await run(
        ['workspace', '@actual-app/web', 'build:browser', '--outDir', webRoot],
        { REACT_APP_NETLIFY: 'true', PUBLIC_URL: '/' },
      );
      const { showDemo } =
        await import('../packages/desktop-client/bin/demo.mts');
      return showDemo;
    },
    process.argv.includes('--smoke'),
  );
} catch (error) {
  console.error(
    'Demo failed:',
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
}
