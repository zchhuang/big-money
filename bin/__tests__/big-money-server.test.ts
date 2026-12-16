import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { checksProblem } from '../big-money-server/checks.mts';
import { agentPlist, parseTime } from '../big-money-server/launchd.mts';
import { createMacApp } from '../big-money-server/mac-app.mts';
import { createReleases } from '../big-money-server/releases.mts';

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

/**
 * A real repository and home folder. The "server" writes its version into the
 * data when it starts, as a migration would, and is healthy unless the
 * version's file says "broken".
 */
function setUp() {
  const root = mkdtempSync(path.join(tmpdir(), 'big-money-'));
  folders.push(root);
  const origin = path.join(root, 'origin');
  const home = path.join(root, 'home');
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-C', origin, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args],
      { encoding: 'utf8' },
    ).trim();
  mkdirSync(path.join(origin, 'packages/loot-core/migrations'), {
    recursive: true,
  });
  mkdirSync(home);
  git('init', '-q', '-b', 'main');

  function commit(version: string, migration?: string) {
    writeFileSync(path.join(origin, 'version'), version);
    if (migration) {
      writeFileSync(
        path.join(origin, 'packages/loot-core/migrations', migration),
        '',
      );
    }
    git('add', '.');
    git('commit', '-q', '-m', version);
    return git('rev-parse', 'HEAD');
  }

  commit('one', '1.sql');
  const checkout = path.join(home, 'app');
  execFileSync('git', ['clone', '-q', origin, checkout]);

  const ledger = path.join(home, 'data', 'ledger');
  const version = () =>
    readFileSync(path.join(home, 'current', 'version'), 'utf8');
  let isUp = false;
  const service = {
    stop: vi.fn(async () => {
      isUp = false;
    }),
    start: vi.fn(async () => {
      isUp = true;
      writeFileSync(ledger, `${readFileSync(ledger, 'utf8')},${version()}`);
    }),
    waitUntilHealthy: vi.fn(async () => version() !== 'broken'),
  };
  const releases = createReleases({
    home,
    log: vi.fn(),
    build(dir) {
      if (readFileSync(path.join(dir, 'version'), 'utf8') === 'unbuildable') {
        throw new Error('build failed');
      }
    },
    service,
  });
  releases.adopt(checkout);
  writeFileSync(ledger, 'mine');
  const deployMain = () => releases.deploy(releases.resolveCommit('main'));
  return {
    commit,
    deployMain,
    home,
    isUp: () => isUp,
    ledger: () => readFileSync(ledger, 'utf8'),
    releases,
    service,
    version,
  };
}

describe('updating the server', () => {
  it('moves to the new version and keeps the data', async () => {
    const server = setUp();
    const commit = server.commit('two');
    expect(await server.deployMain()).toEqual({ outcome: 'updated', commit });
    expect(server.version()).toBe('two');
    expect(server.ledger()).toBe('mine,two');
    expect(existsSync(path.join(server.home, 'data.before-update'))).toBe(
      false,
    );
    expect(await server.deployMain()).toEqual({ outcome: 'unchanged', commit });
  });

  it('puts the old version and its data back when the new one fails', async () => {
    const server = setUp();
    const broken = server.commit('broken');
    expect((await server.deployMain()).outcome).toBe('rolled-back');
    expect(server.version()).toBe('one');
    expect(server.isUp()).toBe(true);
    // Nothing the failed version wrote is left; what it wrote is set aside.
    expect(server.ledger()).toBe('mine,one');
    expect(
      readFileSync(path.join(server.home, 'data.failed-update/ledger'), 'utf8'),
    ).toBe('mine,broken');
    expect(server.releases.skippedCommit()).toBe(broken);
    expect(readdirSync(path.join(server.home, 'releases'))).toHaveLength(1);
    server.commit('three');
    await server.deployMain();
    expect(server.releases.skippedCommit()).toBeNull();
  });

  it('leaves the running server alone when the build fails', async () => {
    const server = setUp();
    server.commit('unbuildable');
    await expect(server.deployMain()).rejects.toThrow('build failed');
    expect(server.ledger()).toBe('mine');
    expect(readdirSync(path.join(server.home, 'releases'))).toHaveLength(1);
    server.commit('three');
    expect((await server.deployMain()).outcome).toBe('updated');
  });

  it('keeps two versions and can go back one', async () => {
    const server = setUp();
    server.commit('two');
    await server.deployMain();
    const three = server.commit('three');
    await server.deployMain();
    expect(readdirSync(path.join(server.home, 'releases'))).toHaveLength(2);
    expect((await server.releases.undo()).outcome).toBe('updated');
    expect(server.version()).toBe('two');
    expect(server.releases.skippedCommit()).toBe(three);
    expect((await server.releases.undo()).outcome).toBe('updated');
    expect(server.version()).toBe('three');
  });

  it('refuses to go back past a change to how data is stored', async () => {
    const server = setUp();
    server.commit('two', '2.sql');
    await server.deployMain();
    await expect(server.releases.undo()).rejects.toThrow('Restore the backup');
    expect(server.version()).toBe('two');
  });

  it('refuses an older version that lacks a migration', async () => {
    const server = setUp();
    const old = server.releases.currentCommit() ?? '';
    server.commit('two', '2.sql');
    await server.deployMain();
    await expect(server.releases.deploy(old)).rejects.toThrow('lacks a change');
    expect(server.version()).toBe('two');
  });

  it('starts the old version again when it cannot be stopped cleanly', async () => {
    const server = setUp();
    server.commit('two');
    server.service.stop.mockRejectedValueOnce(new Error('did not stop'));
    await expect(server.deployMain()).rejects.toThrow('did not stop');
    expect(server.isUp()).toBe(true);
    expect(server.version()).toBe('one');
  });

  it('runs one update at a time, and ignores a lock left by a crash', async () => {
    const server = setUp();
    server.commit('two');
    const commit = server.releases.resolveCommit('main');
    const results = await Promise.allSettled([
      server.releases.deploy(commit),
      server.releases.deploy(commit),
    ]);
    expect(results.map(result => result.status)).toEqual([
      'fulfilled',
      'rejected',
    ]);
    server.commit('three');
    // This process's number, but not its start time: a reused number.
    writeFileSync(
      path.join(server.home, 'update.lock'),
      `${process.pid} some other time`,
    );
    expect((await server.deployMain()).outcome).toBe('updated');
  });
});

describe('a switch that was cut off', () => {
  /** Leaves the folders as they are at the moment the new version starts. */
  async function cutOff() {
    const server = setUp();
    server.commit('two');
    const snapshot = path.join(path.dirname(server.home), 'snapshot');
    server.service.waitUntilHealthy.mockImplementationOnce(async () => {
      execFileSync('cp', ['-a', server.home, snapshot]);
      return true;
    });
    await server.deployMain();
    rmSync(server.home, { recursive: true });
    execFileSync('mv', [snapshot, server.home]);
    rmSync(path.join(server.home, 'update.lock'));
    return server;
  }
  const at = (server: { home: string }, name: string) =>
    path.join(server.home, name);

  it('goes back to the old version and data when the new one had not proved itself', async () => {
    const server = await cutOff();
    expect(server.version()).toBe('two');
    expect(server.releases.recoverBeforeStart()).toBe('restored');
    expect(server.version()).toBe('one');
    expect(server.ledger()).toBe('mine');
    expect(readFileSync(at(server, 'data.failed-update/ledger'), 'utf8')).toBe(
      'mine,two',
    );
    expect(server.releases.recoverBeforeStart()).toBe('nothing');
  });

  it('recovers when it was cut off while putting the data back', async () => {
    const server = await cutOff();
    renameSync(at(server, 'data'), at(server, 'data.failed-update'));
    expect(server.releases.recoverBeforeStart()).toBe('restored');
    expect(server.version()).toBe('one');
    expect(server.ledger()).toBe('mine');
  });

  it('never uses a half-made copy of the data', async () => {
    const server = await cutOff();
    rmSync(at(server, 'data.before-update'), { recursive: true });
    mkdirSync(at(server, 'data.copying'));
    const whole = server.ledger();
    expect(server.releases.recoverBeforeStart()).toBe('restored');
    expect(server.ledger()).toBe(whole);
    expect(existsSync(at(server, 'data.copying'))).toBe(false);
  });

  it('keeps the new version when it had proved itself', async () => {
    const server = await cutOff();
    renameSync(at(server, 'data.before-update'), at(server, 'data.replaced'));
    expect(server.releases.recoverBeforeStart()).toBe('finished');
    expect(server.version()).toBe('two');
    expect(server.ledger()).toBe('mine,two');
    expect(existsSync(at(server, 'data.replaced'))).toBe(false);
    expect((await server.releases.undo()).outcome).toBe('updated');
    expect(server.version()).toBe('one');
  });

  it('is finished by the next update', async () => {
    const server = await cutOff();
    server.commit('three');
    expect((await server.deployMain()).outcome).toBe('updated');
    expect(server.version()).toBe('three');
    expect(server.ledger()).toBe('mine,one,three');
  });
});

describe('deciding whether to update', () => {
  const run = (status: string, conclusion: string | null, name = 'extra') => ({
    name,
    status,
    conclusion,
  });
  const required = ['lint', 'test', 'typecheck', 'validate-cli'].map(name =>
    run('completed', 'success', name),
  );

  it('takes only a commit whose checks all finished and passed', () => {
    expect(
      checksProblem([...required, run('completed', 'skipped')]),
    ).toBeNull();
    // One quick check that passed is not the whole test run.
    expect(checksProblem([run('completed', 'success')])).toContain('no result');
    expect(checksProblem([...required, run('in_progress', null)])).toContain(
      'still',
    );
    expect(checksProblem([...required, run('completed', 'failure')])).toContain(
      'failed',
    );
  });
});

describe('the macOS service files', () => {
  it('reads times of day', () => {
    expect(parseTime('4:05')).toEqual({ hour: 4, minute: 5 });
    expect(() => parseTime('24:00')).toThrow('not a time');
  });

  it('escapes what it writes', () => {
    const plist = agentPlist({
      label: 'x',
      program: ['/a&b'],
      environment: {},
      logFile: '/log',
      when: { hour: 4, minute: 0 },
    });
    expect(plist).toContain('/a&amp;b');
    expect(plist).toContain('<key>Hour</key><integer>4</integer>');
    expect(plist).not.toContain('KeepAlive');
  });
});

describe('updating the Mac app', () => {
  function setUpApp({ isInstalled = true, builds = true } = {}) {
    const home = mkdtempSync(path.join(tmpdir(), 'big-money-app-'));
    folders.push(home);
    const app = path.join(home, 'Applications', 'Big Money.app');
    mkdirSync(isInstalled ? app : path.dirname(app), { recursive: true });
    if (isInstalled) writeFileSync(path.join(app, 'screens'), 'old');
    const release = path.join(home, 'release');
    mkdirSync(release);
    writeFileSync(path.join(release, 'native'), 'for node');
    const build = vi.fn((dir: string) => {
      writeFileSync(path.join(dir, 'native'), 'for electron');
      if (!builds) return;
      const built = path.join(
        dir,
        'packages/desktop-electron/dist/mac-arm64/Big Money.app',
      );
      mkdirSync(built, { recursive: true });
      writeFileSync(path.join(built, 'screens'), 'new');
    });
    const macApp = createMacApp({
      home,
      app,
      build,
      log: vi.fn(),
      verify: vi.fn(),
    });
    const screens = () => readFileSync(path.join(app, 'screens'), 'utf8');
    return { app, build, macApp, release, screens };
  }

  it('replaces the app once per version and leaves the release alone', async () => {
    const { app, build, macApp, release, screens } = setUpApp();
    expect(await macApp.update(release, 'abc')).toBe('updated');
    expect(screens()).toBe('new');
    expect(macApp.version()).toBe('abc');
    expect(readFileSync(path.join(release, 'native'), 'utf8')).toBe('for node');
    expect(readdirSync(path.dirname(app))).toEqual(['Big Money.app']);
    expect(await macApp.update(release, 'abc')).toBe('unchanged');
    expect(build).toHaveBeenCalledTimes(1);
  });

  it('keeps the old app when the build makes none', async () => {
    const { macApp, release, screens } = setUpApp({ builds: false });
    await expect(macApp.update(release, 'abc')).rejects.toThrow('did not make');
    expect(screens()).toBe('old');
    expect(macApp.version()).toBeNull();
  });

  it('builds nothing when no app is installed', async () => {
    const { build, macApp, release } = setUpApp({ isInstalled: false });
    expect(await macApp.update(release, 'abc')).toBe('unchanged');
    expect(build).not.toHaveBeenCalled();
  });
});
