import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { load } from 'migrate';
import { describe, expect, it, vi } from 'vitest';

import { loadMigrationModules } from './migrations';

const migrationModule = {
  up: vi.fn(),
  down: vi.fn(),
};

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
