import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

/** How the server process is started and stopped; launchd outside tests. */
export type ServiceControl = {
  /** Resolves once the server has exited and its port is free. */
  stop: () => Promise<void>;
  start: () => Promise<void>;
  /** Resolves true once it answers, false once it is clear that it won't. */
  waitUntilHealthy: () => Promise<boolean>;
};

export type ReleaseOptions = {
  home: string;
  service: ServiceControl;
  /** Installs and builds the release in `dir`. Throws when it fails. */
  build: (dir: string) => void;
  log?: (message: string) => void;
};

export type DeployResult =
  | { outcome: 'updated' | 'unchanged'; commit: string }
  | { outcome: 'rolled-back'; commit: string; failed: string };

const MIGRATION_FOLDERS = [
  'packages/sync-server/migrations',
  'packages/loot-core/migrations',
];

export function paths(home: string) {
  return {
    current: path.join(home, 'current'),
    previous: path.join(home, 'previous'),
    releases: path.join(home, 'releases'),
    data: path.join(home, 'data'),
    dataBefore: path.join(home, 'data.before-update'),
    dataFailed: path.join(home, 'data.failed-update'),
    lock: path.join(home, 'update.lock'),
    skipped: path.join(home, 'skipped-version.txt'),
  };
}

function git(dir: string, ...args: string[]) {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
}

/** Copies a folder; on a Mac's disk the copy shares space with the original. */
function copyFolder(from: string, to: string) {
  const flags = process.platform === 'darwin' ? ['-Rcp'] : ['-a'];
  execFileSync('cp', [...flags, from, to]);
}

function readLink(link: string): string | null {
  try {
    return path.resolve(path.dirname(link), readlinkSync(link));
  } catch {
    return null;
  }
}

function pointTo(link: string, target: string) {
  const temporary = `${link}.new`;
  rmSync(temporary, { force: true });
  symlinkSync(path.relative(path.dirname(link), target), temporary);
  renameSync(temporary, link);
}

function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function withLock<T>(lock: string, action: () => Promise<T>) {
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, 'utf8'));
    if (pid && isRunning(pid)) {
      throw new Error('Another update is running. Try again when it is done.');
    }
    rmSync(lock);
  }
  writeFileSync(lock, String(process.pid), { flag: 'wx' });
  try {
    return await action();
  } finally {
    rmSync(lock, { force: true });
  }
}

function migrationNames(release: string) {
  return MIGRATION_FOLDERS.flatMap(folder => {
    const dir = path.join(release, folder);
    return existsSync(dir)
      ? readdirSync(dir).map(name => `${folder}/${name}`)
      : [];
  }).sort();
}

export function createReleases({
  home,
  service,
  build,
  log = console.log,
}: ReleaseOptions) {
  const at = paths(home);

  function currentCommit() {
    const release = readLink(at.current);
    return release ? git(release, 'rev-parse', 'HEAD') : null;
  }

  /** The version that last failed or was undone: not one to retry unasked. */
  function skippedCommit() {
    return existsSync(at.skipped) ? readFileSync(at.skipped, 'utf8') : null;
  }

  /** The commit `ref` names on GitHub now. */
  function resolveCommit(ref: string) {
    const release = readLink(at.current);
    if (!release) throw new Error('Big Money is not installed here yet.');
    git(release, 'fetch', '--quiet', 'origin', ref);
    return git(release, 'rev-parse', 'FETCH_HEAD');
  }

  function prepare(commit: string) {
    const release = path.join(at.releases, commit.slice(0, 12));
    const current = readLink(at.current);
    if (!current) throw new Error('Big Money is not installed here yet.');
    if (release === current) return release;
    // A folder left here may be half built: only `current` is known good.
    rmSync(release, { recursive: true, force: true });
    try {
      copyFolder(current, release);
      git(release, 'checkout', '--quiet', '--force', '--detach', commit);
      build(release);
    } catch (error) {
      rmSync(release, { recursive: true, force: true });
      throw error;
    }
    return release;
  }

  function prune() {
    const keep = new Set([readLink(at.current), readLink(at.previous)]);
    for (const name of readdirSync(at.releases)) {
      const release = path.join(at.releases, name);
      if (!keep.has(release)) rmSync(release, { recursive: true, force: true });
    }
  }

  /** Puts `release` in service; on failure puts the old one and its data back. */
  async function switchTo(release: string): Promise<boolean> {
    const old = readLink(at.current);
    if (!old) throw new Error('Big Money is not installed here yet.');
    if (existsSync(at.dataBefore)) {
      throw new Error(
        `An earlier update stopped halfway. ${at.dataBefore} holds the data from before it. Check it before updating again.`,
      );
    }

    await service.stop();
    try {
      copyFolder(at.data, at.dataBefore);
    } catch (error) {
      rmSync(at.dataBefore, { recursive: true, force: true });
      await service.start();
      throw error;
    }
    pointTo(at.current, release);
    let healthy = false;
    try {
      await service.start();
      healthy = await service.waitUntilHealthy();
    } catch (error) {
      log(String(error));
    }
    if (healthy) {
      pointTo(at.previous, old);
      rmSync(at.dataBefore, { recursive: true, force: true });
      prune();
      return true;
    }

    log('The new version did not start. Putting the old one back.');
    await service.stop();
    rmSync(at.dataFailed, { recursive: true, force: true });
    renameSync(at.data, at.dataFailed);
    renameSync(at.dataBefore, at.data);
    pointTo(at.current, old);
    await service.start();
    if (!(await service.waitUntilHealthy())) {
      throw new Error('The old version did not start either. See the log.');
    }
    return false;
  }

  async function deploy(commit: string): Promise<DeployResult> {
    return withLock(at.lock, async () => {
      const before = currentCommit();
      if (before === commit) return { outcome: 'unchanged', commit };
      log(`Building ${commit.slice(0, 9)} while the server keeps running`);
      const release = prepare(commit);
      log('Switching over');
      if (await switchTo(release)) {
        rmSync(at.skipped, { force: true });
        return { outcome: 'updated', commit };
      }
      writeFileSync(at.skipped, commit);
      prune();
      return { outcome: 'rolled-back', commit: before ?? '', failed: commit };
    });
  }

  /** Goes back one version, unless that version cannot read today's data. */
  async function undo(): Promise<DeployResult> {
    return withLock(at.lock, async () => {
      const current = readLink(at.current);
      const previous = readLink(at.previous);
      if (!current || !previous || !existsSync(previous)) {
        throw new Error('There is no earlier version to go back to.');
      }
      if (
        migrationNames(current).join('\n') !==
        migrationNames(previous).join('\n')
      ) {
        throw new Error(
          'The last update changed how data is stored, so the version before it cannot read it. Restore the backup made before the update instead: see docs/big-money/BACKUP.md.',
        );
      }
      const commit = git(previous, 'rev-parse', 'HEAD');
      const undone = git(current, 'rev-parse', 'HEAD');
      if (await switchTo(previous)) {
        writeFileSync(at.skipped, undone);
        return { outcome: 'updated', commit };
      }
      return { outcome: 'rolled-back', commit: undone, failed: commit };
    });
  }

  /** Adopts a built checkout as the first release. */
  function adopt(checkout: string) {
    if (existsSync(at.current)) throw new Error('Already installed.');
    const commit = git(checkout, 'rev-parse', 'HEAD');
    mkdirSync(at.releases, { recursive: true, mode: 0o700 });
    mkdirSync(at.data, { recursive: true, mode: 0o700 });
    const release = path.join(at.releases, commit.slice(0, 12));
    renameSync(checkout, release);
    pointTo(at.current, release);
    return commit;
  }

  return {
    adopt,
    currentCommit,
    deploy,
    resolveCommit,
    skippedCommit,
    undo,
  };
}
