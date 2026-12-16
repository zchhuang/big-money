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
  /** Resolves once the server has exited. */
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

type SwitchRecord = { from: string; to: string };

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
    dataPartial: path.join(home, 'data.copying'),
    dataDone: path.join(home, 'data.replaced'),
    dataFailed: path.join(home, 'data.failed-update'),
    lock: path.join(home, 'update.lock'),
    switching: path.join(home, 'switching.json'),
    skipped: path.join(home, 'skipped-version.txt'),
  };
}

function git(dir: string, ...args: string[]) {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
}

/** Copies a folder; on a Mac's disk the copy shares space with the original. */
export function copyFolder(from: string, to: string) {
  const flags = process.platform === 'darwin' ? ['-Rcp'] : ['-a'];
  execFileSync('cp', [...flags, from, to]);
}

/** Writes a file that, even after a power cut, is whole or not there. */
function writeWhole(file: string, text: string) {
  const temporary = `${file}.new`;
  writeFileSync(temporary, text, { flush: true });
  renameSync(temporary, file);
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

/** The process and when it started, so a reused number is not mistaken for it. */
function identifyProcess(pid: number): string | null {
  try {
    const started = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
      encoding: 'utf8',
      env: { ...process.env, LC_ALL: 'C' },
    }).trim();
    return started ? `${pid} ${started}` : null;
  } catch {
    return null;
  }
}

function isLocked(lock: string) {
  if (!existsSync(lock)) return false;
  const holder = readFileSync(lock, 'utf8');
  return holder !== '' && identifyProcess(Number.parseInt(holder)) === holder;
}

async function withLock<T>(lock: string, action: () => Promise<T>) {
  if (isLocked(lock)) {
    throw new Error('Another update is running. Try again when it is done.');
  }
  rmSync(lock, { force: true });
  writeFileSync(lock, identifyProcess(process.pid) ?? '', { flag: 'wx' });
  try {
    return await action();
  } finally {
    rmSync(lock, { force: true });
  }
}

/** Keeps Ctrl-C or a closed terminal from stopping between two steps. */
async function withoutInterruption<T>(action: () => Promise<T>) {
  const signals = ['SIGINT', 'SIGHUP', 'SIGTERM'] as const;
  const ignore = () => {
    console.log('Finishing the switch first; this takes a moment.');
  };
  for (const signal of signals) process.on(signal, ignore);
  try {
    return await action();
  } finally {
    for (const signal of signals) process.off(signal, ignore);
  }
}

function migrationNames(repository: string, commit: string) {
  return git(
    repository,
    'ls-tree',
    '--name-only',
    commit,
    '--',
    ...MIGRATION_FOLDERS.map(folder => `${folder}/`),
  )
    .split('\n')
    .filter(Boolean);
}

type Version = { repository: string; commit: string };

/** Whether `to` lacks a migration that `from` may already have applied. */
function dropsMigrations(from: Version, to: Version) {
  const kept = new Set(migrationNames(to.repository, to.commit));
  return migrationNames(from.repository, from.commit).some(
    name => !kept.has(name),
  );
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

  /**
   * Cleans up after a switch that was cut off (a power cut, a killed process).
   * Unless the new version had proved itself, the old one and its data go back.
   * Only moves files; the server must be stopped. `run.sh` calls this before
   * every start, so a cut-off switch heals itself.
   */
  function recover(): 'nothing' | 'finished' | 'restored' {
    rmSync(at.dataPartial, { recursive: true, force: true });
    if (!existsSync(at.switching)) {
      rmSync(at.dataDone, { recursive: true, force: true });
      return 'nothing';
    }
    const { from, to }: SwitchRecord = JSON.parse(
      readFileSync(at.switching, 'utf8'),
    );
    // `dataBefore` becomes `dataDone` at the moment the new version is kept.
    const isKept = existsSync(at.dataDone);
    if (isKept) {
      pointTo(at.previous, from);
    } else {
      // The link goes first: until the data is back, this runs again.
      pointTo(at.current, from);
      if (existsSync(at.dataBefore)) {
        if (existsSync(at.data)) {
          rmSync(at.dataFailed, { recursive: true, force: true });
          renameSync(at.data, at.dataFailed);
        }
        renameSync(at.dataBefore, at.data);
      }
      writeFileSync(at.skipped, git(to, 'rev-parse', 'HEAD'));
    }
    rmSync(at.switching);
    rmSync(at.dataDone, { recursive: true, force: true });
    return isKept ? 'finished' : 'restored';
  }

  /** `recover`, unless an update is running now and will finish by itself. */
  function recoverBeforeStart() {
    return isLocked(at.lock) ? 'nothing' : recover();
  }

  async function startAndWait() {
    await service.start();
    return service.waitUntilHealthy();
  }

  /** Puts `to` in service; on failure puts the old one and its data back. */
  async function switchTo(to: string): Promise<boolean> {
    const from = readLink(at.current);
    if (!from) throw new Error('Big Money is not installed here yet.');

    rmSync(at.dataDone, { recursive: true, force: true });
    rmSync(at.dataPartial, { recursive: true, force: true });
    try {
      await service.stop();
      copyFolder(at.data, at.dataPartial);
      const record: SwitchRecord = { from, to };
      writeWhole(at.switching, JSON.stringify(record));
      renameSync(at.dataPartial, at.dataBefore);
    } catch (error) {
      rmSync(at.switching, { force: true });
      rmSync(at.dataPartial, { recursive: true, force: true });
      await service.start();
      throw error;
    }

    let isHealthy = false;
    try {
      pointTo(at.current, to);
      isHealthy = await startAndWait();
    } catch (error) {
      log(String(error));
    }
    if (isHealthy) {
      renameSync(at.dataBefore, at.dataDone);
      recover();
      return true;
    }

    log('The new version did not start. Putting the old one back.');
    await service.stop();
    recover();
    if (!(await startAndWait())) {
      throw new Error('The old version did not start either. See the log.');
    }
    return false;
  }

  /** Runs `action` alone, after finishing any update that was cut off. */
  function exclusively<T>(action: () => Promise<T>) {
    return withLock(at.lock, () =>
      withoutInterruption(async () => {
        if (existsSync(at.switching)) {
          log('Finishing an update that was cut off');
          await service.stop();
          recover();
          await service.start();
        }
        return action();
      }),
    );
  }

  async function deploy(commit: string): Promise<DeployResult> {
    return exclusively(async () => {
      const current = readLink(at.current);
      const before = currentCommit();
      if (!current || !before) {
        throw new Error('Big Money is not installed here yet.');
      }
      if (before === commit) return { outcome: 'unchanged', commit };
      // Each release has its own history, and `current` may have changed since
      // the commit was looked up.
      git(current, 'fetch', '--quiet', 'origin', commit);
      if (
        dropsMigrations(
          { repository: current, commit: before },
          { repository: current, commit },
        )
      ) {
        throw new Error(
          `${commit.slice(0, 9)} lacks a change to how data is stored that the running version has, so it cannot read today's data.`,
        );
      }
      log(`Building ${commit.slice(0, 9)} while the server keeps running`);
      const release = prepare(commit);
      log('Switching over');
      if (await switchTo(release)) {
        rmSync(at.skipped, { force: true });
        prune();
        return { outcome: 'updated', commit };
      }
      prune();
      return { outcome: 'rolled-back', commit: before, failed: commit };
    });
  }

  /** Goes back one version, unless that version cannot read today's data. */
  async function undo(): Promise<DeployResult> {
    return exclusively(async () => {
      const previous = readLink(at.previous);
      const current = readLink(at.current);
      const undone = currentCommit();
      if (!current || !undone || !previous || !existsSync(previous)) {
        throw new Error('There is no earlier version to go back to.');
      }
      const commit = git(previous, 'rev-parse', 'HEAD');
      if (
        dropsMigrations(
          { repository: current, commit: undone },
          { repository: previous, commit },
        )
      ) {
        throw new Error(
          'The last update changed how data is stored, so the version before it cannot read it. Restore the backup made before the update instead: see docs/big-money/BACKUP.md.',
        );
      }
      if (await switchTo(previous)) {
        writeFileSync(at.skipped, undone);
        return { outcome: 'updated', commit };
      }
      return { outcome: 'rolled-back', commit: undone, failed: commit };
    });
  }

  /** Adopts a built checkout as the first release. */
  function adopt(checkout: string) {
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
    exclusively,
    currentRelease: () => readLink(at.current),
    recoverBeforeStart,
    resolveCommit,
    skippedCommit,
    undo,
  };
}
