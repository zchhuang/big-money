#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import type * as BrowserDriver from '../packages/desktop-client/bin/demo.mts';

import { runDemo } from './demo-server.mts';

const source = resolve(import.meta.dirname, '..');
const channel = process.argv.includes('--chrome') ? 'chrome' : 'chromium';

// Yarn installs in the temporary checkout. Playwright launches in this
// process, so both must agree on the browser cache before either starts.
const cache = process.env.PLAYWRIGHT_BROWSERS_PATH;
if (cache && cache !== '0') {
  process.env.PLAYWRIGHT_BROWSERS_PATH = resolve(
    process.env.INIT_CWD || process.cwd(),
    cache,
  );
}

try {
  await runDemo(async (webRoot, signal, buildEnv) => {
    const root = resolve(dirname(webRoot), 'source');
    const execute = async (
      command: string,
      args: string[],
      cwd: string,
      env: NodeJS.ProcessEnv = {},
    ) => {
      signal.throwIfAborted();
      const child = spawn(command, args, {
        cwd,
        stdio: 'inherit',
        env: { ...buildEnv, ...env },
      });
      const cancel = () => {
        child.kill();
      };
      signal.addEventListener('abort', cancel, { once: true });
      try {
        const [code] = await once(child, 'close');
        signal.throwIfAborted();
        if (code !== 0) {
          throw new Error(`${command} ${args[0]} failed (exit ${code}).`);
        }
      } finally {
        signal.removeEventListener('abort', cancel);
      }
    };

    console.log('Setting up a temporary demo. Use invented data only.');
    // The web build also replaces the dev worker, plugin and public assets.
    // Build the committed version in a separate local checkout.
    await execute(
      'git',
      [
        'clone',
        '--quiet',
        // Snapshot names can exceed Git for Windows' default path limit
        // below the extra temporary checkout prefix.
        '--config',
        'core.longpaths=true',
        '--shared',
        '--no-tags',
        '--single-branch',
        source,
        root,
      ],
      source,
    );
    const yarn = /^yarnPath:\s*(.+)$/m.exec(
      readFileSync(resolve(root, '.yarnrc.yml'), 'utf8'),
    )?.[1];
    if (!yarn) throw new Error('No pinned Yarn release in .yarnrc.yml');
    const run = (args: string[], env?: NodeJS.ProcessEnv) =>
      execute(process.execPath, [yarn, ...args], root, env);
    await run(['install', '--immutable']);
    if (channel === 'chromium') {
      await run([
        'workspace',
        '@actual-app/web',
        'playwright',
        'install',
        'chromium',
        '--no-shell',
      ]);
    }
    await run(['build:plugins-service']);
    await run(['workspace', '@actual-app/sync-server', 'build']);
    // Keep the fixture-enabled bundle separate from production builds.
    await run(
      ['workspace', '@actual-app/web', 'build:browser', '--outDir', webRoot],
      { REACT_APP_NETLIFY: 'true', PUBLIC_URL: '/' },
    );
    const driver = pathToFileURL(
      resolve(root, 'packages/desktop-client/bin/demo.mts'),
    );
    const { showDemo }: typeof BrowserDriver = await import(driver.href);
    return {
      root,
      showDemo: (url, smoke, signal) => showDemo(url, smoke, signal, channel),
    };
  }, process.argv.includes('--smoke'));
} catch (error) {
  console.error(
    'Demo failed:',
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
}
