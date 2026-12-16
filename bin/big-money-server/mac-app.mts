// The Mac app is a window onto the server, but carries its own screens. So it
// is rebuilt from the version the server runs, after the server has moved.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { copyFolder } from './releases.mts';

const NAME = 'Big Money.app';
const QUIT_TIMEOUT_MS = 30_000;

export type MacAppOptions = {
  home: string;
  /** The installed app. Without one there, nothing is built. */
  app: string;
  /** Builds the app in `dir`, a copy of the running release. */
  build: (dir: string) => void;
  /** Throws unless macOS would accept the built app. */
  verify?: (app: string) => void;
  log?: (message: string) => void;
};

function verifySignature(app: string) {
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], {
    stdio: 'pipe',
  });
}

function isAppRunning(app: string) {
  return spawnSync('pgrep', ['-f', `^${app}/Contents/MacOS/`]).status === 0;
}

/** Asks the app to quit, as the menu does, and waits until it has. */
async function quit(app: string) {
  spawnSync('osascript', [
    '-e',
    'on run argv\ntell application (item 1 of argv) to quit\nend run',
    app,
  ]);
  const deadline = Date.now() + QUIT_TIMEOUT_MS;
  while (isAppRunning(app)) {
    if (Date.now() > deadline) throw new Error('The Mac app did not quit.');
    await sleep(250);
  }
}

export function findBuiltApp(dir: string) {
  const dist = path.join(dir, 'packages', 'desktop-electron', 'dist');
  const folder = existsSync(dist)
    ? readdirSync(dist).find(name => existsSync(path.join(dist, name, NAME)))
    : undefined;
  if (!folder) throw new Error('The build did not make the Mac app.');
  return path.join(dist, folder, NAME);
}

export function createMacApp({
  home,
  app,
  build,
  verify = verifySignature,
  log = console.log,
}: MacAppOptions) {
  const versionFile = path.join(home, 'mac-app-version.txt');
  const workFolder = path.join(home, 'mac-app-build');

  const isInstalled = () => existsSync(app);
  const version = () =>
    existsSync(versionFile) ? readFileSync(versionFile, 'utf8') : null;

  /** Brings the app to `commit`. The old app stays until the new one is ready. */
  async function update(release: string, commit: string) {
    if (!isInstalled() || version() === commit) return 'unchanged';
    log('Building the Mac app for this version');
    // Beside the installed app, so that swapping them is one rename each.
    const next = path.join(path.dirname(app), `.${path.basename(app)}.next`);
    const old = path.join(path.dirname(app), `.${path.basename(app)}.old`);
    rmSync(workFolder, { recursive: true, force: true });
    rmSync(next, { recursive: true, force: true });
    try {
      // A copy: packaging rebuilds native modules for Electron, and the server
      // needs the ones built for Node.
      copyFolder(release, workFolder);
      build(workFolder);
      const built = findBuiltApp(workFolder);
      verify(built);
      copyFolder(built, next);

      const wasRunning = isAppRunning(app);
      if (wasRunning) await quit(app);
      rmSync(old, { recursive: true, force: true });
      renameSync(app, old);
      try {
        renameSync(next, app);
      } catch (error) {
        renameSync(old, app);
        throw error;
      }
      writeFileSync(versionFile, commit);
      rmSync(old, { recursive: true, force: true });
      if (wasRunning) spawnSync('open', ['-g', app]);
    } finally {
      rmSync(next, { recursive: true, force: true });
      rmSync(workFolder, { recursive: true, force: true });
    }
    return 'updated';
  }

  return { isInstalled, update, version };
}
