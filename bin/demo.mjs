#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { runDemo } from './demo-server.mts';

const root = resolve(import.meta.dirname, '..');
const yarn = /^yarnPath:\s*(.+)$/m.exec(
  readFileSync(resolve(root, '.yarnrc.yml'), 'utf8'),
)?.[1];
if (!yarn) throw new Error('No pinned Yarn release in .yarnrc.yml');

function run(args, env = {}) {
  execFileSync(process.execPath, [yarn, ...args], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
}

try {
  await runDemo(
    root,
    async webRoot => {
      console.log('Setting up a temporary demo. Use invented data only.');
      run(['install', '--immutable']);
      run([
        'workspace',
        '@actual-app/web',
        'playwright',
        'install',
        'chromium',
        '--no-shell',
      ]);
      run(['build:plugins-service']);
      run(['workspace', '@actual-app/sync-server', 'build']);
      // Keep the fixture-enabled bundle separate from production builds.
      run(
        ['workspace', '@actual-app/web', 'build:browser', '--outDir', webRoot],
        { REACT_APP_NETLIFY: 'true' },
      );
      const { showDemo } =
        await import('../packages/desktop-client/bin/demo.mjs');
      return showDemo;
    },
    process.argv.includes('--smoke'),
  );
} catch (error) {
  console.error('Demo failed:', error.message);
  process.exitCode = 1;
}
