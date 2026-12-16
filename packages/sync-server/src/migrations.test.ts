import {
  linkSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { load } from 'migrate';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createMigrationStore } from './migration-record';
import { loadMigrationModules } from './migrations';

const migrationModule = {
  up: vi.fn(),
  down: vi.fn(),
};

describe('the migration record', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
  });
  function runOn(stateStore: ReturnType<typeof createMigrationStore>) {
    return new Promise<void>((resolve, reject) => {
      const migrations = {
        '1-a.js': { up: vi.fn(async () => undefined), down: vi.fn() },
      };
      load({ stateStore, migrations }, (error, set) => {
        if (error) return reject(error);
        set.up(failure => (failure ? reject(failure) : resolve()));
      });
    });
  }
  function newFile() {
    dirs.push(mkdtempSync(path.join(tmpdir(), 'migrate-record-')));
    return path.join(dirs[0], '.migrate');
  }

  it('is replaced whole, never written in place', async () => {
    const file = newFile();
    const before = JSON.stringify({ lastRun: null, migrations: [] });
    writeFileSync(file, before);
    // A second name for the old file: writing in place would change it too.
    linkSync(file, `${file}.old`);
    await runOn(createMigrationStore(file));
    expect(readFileSync(`${file}.old`, 'utf8')).toBe(before);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      lastRun: '1-a.js',
      migrations: [{ title: '1-a.js', timestamp: expect.any(Number) }],
    });
  });

  it("is not taken for a new server's when it is damaged", async () => {
    const file = newFile();
    writeFileSync(file, '');
    await expect(runOn(createMigrationStore(file))).rejects.toThrow('damaged');
  });
});

describe('migrations', () => {
  it('preserves the legacy JavaScript title for a TypeScript migration', async () => {
    const migrations = await loadMigrationModules({
      '../migrations/1694360000000-create-folders.ts': async () =>
        migrationModule,
    });

    expect(Object.keys(migrations)).toEqual([
      '1694360000000-create-folders.js',
    ]);
  });

  it('rejects duplicate migration titles after normalization', async () => {
    const loader = async () => migrationModule;

    await expect(
      loadMigrationModules({
        '../migrations/example.js': loader,
        '../migrations/example.ts': loader,
      }),
    ).rejects.toThrow('Duplicate migration title: example.js');
  });

  it('runs a migration that lands after newer ones have run', async () => {
    // A branch's migration can merge after a newer one has already run on a
    // server (W5.1 M2's 1797340000000 after the alerts' 1797500000000).
    // `run` uses this store: a migration with no recorded run still runs.
    const dir = mkdtempSync(path.join(tmpdir(), 'migrate-order-'));
    const stateStore = path.join(dir, '.migrate');
    try {
      writeFileSync(
        stateStore,
        JSON.stringify({
          lastRun: '3-newer.js',
          migrations: [
            { title: '1-older.js', timestamp: 1 },
            { title: '3-newer.js', timestamp: 3 },
          ],
        }),
      );
      const ran: string[] = [];
      const migration = (title: string) => ({
        up: async () => {
          ran.push(title);
        },
        down: vi.fn(),
      });
      await new Promise<void>((resolve, reject) =>
        load(
          {
            stateStore,
            migrations: Object.fromEntries(
              ['1-older.js', '2-landed-late.js', '3-newer.js'].map(t => [
                t,
                migration(t),
              ]),
            ),
          },
          (err, set) => {
            if (err) return reject(err);
            set.up(upErr => (upErr ? reject(upErr) : resolve()));
          },
        ),
      );
      expect(ran).toEqual(['2-landed-late.js']);
      // Recorded, so it does not run again.
      const state = JSON.parse(readFileSync(stateStore, 'utf8'));
      expect(
        state.migrations
          .filter((m: { timestamp: number | null }) => m.timestamp)
          .map((m: { title: string }) => m.title),
      ).toEqual(['1-older.js', '2-landed-late.js', '3-newer.js']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
