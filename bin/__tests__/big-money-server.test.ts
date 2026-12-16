import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { checksProblem } from '../big-money-server/checks.mts';
import { agentPlist, parseTime } from '../big-money-server/launchd.mts';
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
  const releases = createReleases({
    home,
    log: vi.fn(),
    build(dir) {
      if (readFileSync(path.join(dir, 'version'), 'utf8') === 'unbuildable') {
        throw new Error('build failed');
      }
    },
    service: {
      async stop() {
        isUp = false;
      },
      async start() {
        isUp = true;
        writeFileSync(ledger, `${readFileSync(ledger, 'utf8')},${version()}`);
      },
      waitUntilHealthy: async () => version() !== 'broken',
    },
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
  });

  it('refuses to go back past a change to how data is stored', async () => {
    const server = setUp();
    server.commit('two', '2.sql');
    await server.deployMain();
    await expect(server.releases.undo()).rejects.toThrow('Restore the backup');
    expect(server.version()).toBe('two');
  });

  it('refuses to run over an update that stopped halfway', async () => {
    const server = setUp();
    mkdirSync(path.join(server.home, 'data.before-update'));
    server.commit('two');
    await expect(server.deployMain()).rejects.toThrow('stopped halfway');
    expect(server.version()).toBe('one');
  });

  it('runs one update at a time, and ignores a lock left by a crash', async () => {
    const server = setUp();
    server.commit('two');
    const lock = path.join(server.home, 'update.lock');
    writeFileSync(lock, String(process.pid));
    await expect(server.deployMain()).rejects.toThrow('Another update');
    writeFileSync(lock, '99999999');
    expect((await server.deployMain()).outcome).toBe('updated');
  });
});

describe('deciding whether to update', () => {
  const run = (status: string, conclusion: string | null) => ({
    name: 'test',
    status,
    conclusion,
  });

  it('takes only a commit whose checks all finished and passed', () => {
    expect(
      checksProblem([run('completed', 'success'), run('completed', 'skipped')]),
    ).toBeNull();
    expect(checksProblem([])).toContain('no check results');
    expect(checksProblem([run('in_progress', null)])).toContain('still');
    expect(
      checksProblem([run('completed', 'success'), run('completed', 'failure')]),
    ).toContain('failed');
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
