import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';

import {
  acquireServerLock,
  SERVER_LOCK_FILE,
  tryAcquireServerLock,
} from './server-lock';
import type { ServerLock } from './server-lock';

// The lock is held by the operating system for an open connection, so the
// interesting cases need a second process: these children run server-lock.ts
// directly (Node strips its types).
const LOCK_MODULE = join(import.meta.dirname, 'server-lock.ts');

// A thread that, for each folder, waits for the other thread, tries the
// lock, waits again so a winner still holds it while the other tries, then
// lets go. Answers 1 for each round it won.
const RACER = `
  import { parentPort, workerData } from 'node:worker_threads';
  const { tryAcquireServerLock } = await import(workerData.lockModule);
  const sync = new Int32Array(workerData.sync);
  function bothAt(slot, round) {
    if (Atomics.add(sync, slot, 1) % 2 === 1) {
      Atomics.store(sync, slot + 1, round);
      Atomics.notify(sync, slot + 1);
    } else {
      while (Atomics.load(sync, slot + 1) < round) {
        Atomics.wait(sync, slot + 1, round - 1, 10);
      }
    }
  }
  const won = [];
  for (let round = 1; round <= workerData.dirs.length; round++) {
    bothAt(0, round);
    const lock = tryAcquireServerLock(workerData.dirs[round - 1], {
      contentionWaitMs: 20,
    });
    won.push(lock ? 1 : 0);
    bothAt(2, round);
    lock?.release();
  }
  parentPort.postMessage(won);
`;

let dataDir: string;
let held: ServerLock | null | undefined;
const children: ChildProcess[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'bm-lock-'));
  held = undefined;
});

afterEach(() => {
  held?.release();
  for (const child of children.splice(0)) child.kill('SIGKILL');
  rmSync(dataDir, { recursive: true, force: true });
});

/**
 * Starts a process that tries to take the lock, prints `locked` or `busy`,
 * then keeps running (holding the lock if it got it) for `holdMs`.
 */
function startHolder(holdMs = 60_000) {
  const script = `
    import { tryAcquireServerLock } from ${JSON.stringify(LOCK_MODULE)};
    const lock = tryAcquireServerLock(${JSON.stringify(dataDir)});
    console.log(lock ? 'locked' : 'busy');
    setTimeout(() => process.exit(0), ${holdMs});
  `;
  const child = spawn(
    process.execPath,
    ['--no-warnings', '--input-type=module', '-e', script],
    { cwd: join(import.meta.dirname, '../..') },
  );
  children.push(child);
  const answer = new Promise<string>((resolve, reject) => {
    let output = '';
    let errors = '';
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.includes('\n')) resolve(output.trim());
    });
    child.stderr.on('data', chunk => (errors += chunk));
    child.on('exit', () => reject(new Error(`holder exited: ${errors}`)));
  });
  const exited = new Promise<void>(resolve =>
    child.on('exit', () => resolve()),
  );
  return { child, answer, exited };
}

describe('the server lock', () => {
  it('lets one process in and keeps every other out until it lets go', () => {
    held = tryAcquireServerLock(dataDir);
    expect(held).not.toBeNull();
    expect(tryAcquireServerLock(dataDir)).toBeNull();
    held?.release();
    held = tryAcquireServerLock(dataDir);
    expect(held).not.toBeNull();
  });

  it.each(['SIGKILL', 'SIGTERM'] as const)(
    'is free at once after the holder gets %s',
    async signal => {
      const holder = startHolder();
      await expect(holder.answer).resolves.toBe('locked');
      expect(tryAcquireServerLock(dataDir)).toBeNull();

      holder.child.kill(signal);
      await holder.exited;
      held = tryAcquireServerLock(dataDir);
      expect(held).not.toBeNull();
    },
  );

  it('lets only one of two servers starting together in', async () => {
    const first = startHolder();
    const second = startHolder();
    const answers = await Promise.all([first.answer, second.answer]);
    expect(answers.sort()).toEqual(['busy', 'locked']);
  });

  it('lets exactly one in, every time, when two try at the same instant', async () => {
    // Two processes rarely reach the lock in the same microseconds, so this
    // races two threads (SQLite's locks hold between connections of one
    // process too) many times, released together by Atomics. With the
    // exclusive lock taken in exclusive locking mode, about one round in a
    // hundred deadlocked and nobody got the folder.
    const rounds = 300;
    const dirs = Array.from({ length: rounds }, (_, round) => {
      const dir = join(dataDir, `round-${round}`);
      mkdirSync(dir);
      return dir;
    });
    const sync = new SharedArrayBuffer(16);
    const race = () =>
      new Promise<number[]>((resolve, reject) => {
        const worker = new Worker(RACER, {
          eval: true,
          workerData: { lockModule: LOCK_MODULE, sync, dirs },
        });
        worker.once('message', resolve);
        worker.once('error', reject);
      });
    const [a, b] = await Promise.all([race(), race()]);
    const winners = a.map((won, round) => won + b[round]);
    expect(winners.filter(count => count !== 1)).toEqual([]);
  }, 60_000);

  it('waits for a server that is still stopping, then takes over', async () => {
    // The desktop app forks the new server as soon as it signals the old one,
    // which may take a moment to finish its jobs.
    const stopping = startHolder(1000);
    await expect(stopping.answer).resolves.toBe('locked');
    const log = vi.fn();
    held = await acquireServerLock(dataDir, {
      waitMs: 10_000,
      retryMs: 50,
      log,
    });
    expect(held).not.toBeNull();
    // Said once, so a log shows why startup paused.
    expect(log.mock.calls).toEqual([
      [
        `Waiting for another Big Money server, or a restore, to stop using ${dataDir}…`,
      ],
    ]);
  });

  it('gives up with a clear message when the holder does not stop', async () => {
    const holder = startHolder();
    await expect(holder.answer).resolves.toBe('locked');
    await expect(
      acquireServerLock(dataDir, { waitMs: 300, retryMs: 50, log: vi.fn() }),
    ).rejects.toThrow(
      `Another Big Money server, or a restore, is using the data folder ${dataDir}. Stop it first.`,
    );
  });

  it.each<[string, () => string, string]>([
    [
      'a data folder it cannot write to',
      () => {
        chmodSync(dataDir, 0o500);
        return dataDir;
      },
      'SQLITE_CANTOPEN',
    ],
    [
      'a data folder that does not exist',
      () => join(dataDir, 'missing'),
      'Cannot open database because the directory does not exist',
    ],
  ])('names the lock file and the folder for %s', (_case, folder, detail) => {
    const target = folder();
    try {
      expect(() => tryAcquireServerLock(target)).toThrow(
        `Can't create or lock ${join(target, SERVER_LOCK_FILE)} (${detail}). Is the data folder ${target} writable, and on a local disk?`,
      );
    } finally {
      chmodSync(dataDir, 0o700);
    }
  });
});
