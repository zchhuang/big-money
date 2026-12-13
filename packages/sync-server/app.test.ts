import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { load } from 'migrate';
import * as tar from 'tar';

import { decryptArchive } from '#backups/archive';
import { generateBackupKey } from '#backups/keys';
import type { BackupManifest } from '#backups/models';
import { tryAcquireServerLock } from '#backups/server-lock';
import { loadMigrationModules, migrationTitles } from '#migrations';

// The server's entry point, started in this process with the HTTP app
// replaced: what it does with the data folder before serving.
vi.mock('./src/app.js', () => ({ run: vi.fn() }));

const loaders = import.meta.glob<{
  up: () => Promise<void> | void;
  down: () => Promise<void> | void;
}>('./migrations/*.{ts,js}');

let root: string;
let dataDir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'bm-app-'));
  dataDir = join(root, 'data');
  vi.stubEnv('ACTUAL_DATA_DIR', dataDir);
  vi.stubEnv('ACTUAL_SERVER_FILES', join(dataDir, 'server-files'));
  vi.stubEnv('ACTUAL_USER_FILES', join(dataDir, 'user-files'));
  vi.stubEnv('BACKUP_DIR', '');
  vi.stubEnv('BACKUP_RECIPIENTS', '');
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

async function startServer() {
  await import('./app');
  const { run } = await import('./src/app.js');
  // Migrations done, the app is started.
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce(), {
    timeout: 20_000,
    interval: 20,
  });
}

// Applies all but the newest migrations, as an older server version did.
async function olderServer(skip: number) {
  mkdirSync(join(dataDir, 'server-files'), { recursive: true });
  mkdirSync(join(dataDir, 'user-files'));
  const older = new Set(migrationTitles().slice(0, -skip));
  const migrations = await loadMigrationModules(
    Object.fromEntries(
      Object.entries(loaders).filter(([path]) =>
        older.has(
          path.slice(path.lastIndexOf('/') + 1).replace(/\.ts$/, '.js'),
        ),
      ),
    ),
  );
  await new Promise<void>((resolve, reject) => {
    // `.migrate-test`: the state file the server reads in test mode.
    load(
      { stateStore: join(dataDir, '.migrate-test'), migrations },
      (err, set) => {
        if (err) return reject(err);
        set.up(upErr => (upErr ? reject(upErr) : resolve()));
      },
    );
  });
  (await import('#account-db')).getAccountDb().close();
  vi.resetModules();
}

describe('server startup', () => {
  it('takes the data folder before migrations and keeps it while serving', async () => {
    await startServer();
    // A restore, or a second server, is kept out.
    expect(tryAcquireServerLock(dataDir)).toBeNull();
    // Still held after the work at startup is long done.
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(tryAcquireServerLock(dataDir)).toBeNull();
  });

  it('refuses to start on an invalid off-site setting, before touching the data folder, and never prints the secret', async () => {
    const secret = 'fixture-secret-0f3a9c';
    vi.stubEnv('BACKUP_DIR', join(root, 'backups'));
    vi.stubEnv('BACKUP_S3_ENDPOINT', 'http://s3.example.com');
    vi.stubEnv('BACKUP_S3_BUCKET', 'demo-big-money-backups');
    vi.stubEnv('BACKUP_S3_REGION', 'us-west-004');
    vi.stubEnv('BACKUP_S3_ACCESS_KEY_ID', 'fixture-key-id');
    vi.stubEnv('BACKUP_S3_SECRET_ACCESS_KEY', secret);
    // Stops the entry where the real exit would.
    const exit = vi.spyOn(process, 'exit').mockImplementation(code => {
      throw new Error(`exit ${code}`);
    });
    const printed = vi
      .spyOn(console, 'log')
      .mockImplementation(() => undefined);
    try {
      await expect(import('./app')).rejects.toThrow('exit 1');
      const output = printed.mock.calls.flat().map(String).join('\n');
      expect(output).toContain('must start with https://');
      expect(output).not.toContain(secret);
      expect(existsSync(dataDir)).toBe(false);
    } finally {
      exit.mockRestore();
      printed.mockRestore();
    }
  });

  it("backs up before applying an upgrade's migrations", async () => {
    const { identity, recipient } = await generateBackupKey();
    const backupsDir = join(root, 'backups');
    await olderServer(2);
    vi.stubEnv('BACKUP_DIR', backupsDir);
    vi.stubEnv('BACKUP_RECIPIENTS', recipient);
    // Started by the desktop app, which waits while it hears this.
    const postMessage = vi.fn();
    Reflect.set(process, 'parentPort', { postMessage });

    try {
      await startServer();
    } finally {
      Reflect.deleteProperty(process, 'parentPort');
    }

    // Backing up, its progress (a quick backup reports once), then done.
    expect(postMessage.mock.calls).toEqual([
      [{ type: 'server-backing-up' }],
      [{ type: 'server-backup-progress', bytes: expect.any(Number) }],
      [{ type: 'server-backed-up' }],
    ]);
    expect(postMessage.mock.calls[1][0].bytes).toBeGreaterThan(0);
    const [backup] = readdirSync(backupsDir).filter(name =>
      name.endsWith('.age'),
    );
    // Marked, so retention keeps it apart from the scheduled backups.
    const levels = migrationTitles().map(title => title.split('-')[0]);
    expect(backup).toContain(
      `-pre-upgrade-${levels.at(-3)}-${levels.at(-1)}.tar.gz.age`,
    );
    const unpacked = join(root, 'unpacked');
    mkdirSync(unpacked);
    await decryptArchive(
      join(backupsDir, backup),
      [identity],
      join(root, 'backup.tar.gz'),
    );
    await tar.x({
      file: join(root, 'backup.tar.gz'),
      cwd: unpacked,
      filter: path => path === 'manifest.json',
    });
    const manifest: BackupManifest = JSON.parse(
      await import('node:fs/promises').then(fs =>
        fs.readFile(join(unpacked, 'manifest.json'), 'utf8'),
      ),
    );
    // Made before the two pending migrations ran.
    expect(manifest.migrations).toEqual(migrationTitles().slice(0, -2));
  });
});
