import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3';

import { readBackupConfig } from './config';
import { generateBackupKey } from './keys';
import { defaultLayout } from './models';
import { applyBackupSettingsSchema, storeBackupSettings } from './settings';
import {
  backupBeforeMigrations,
  removeStaleStagingAtStart,
  throttleProgress,
} from './startup';

const KNOWN = ['1-first.js', '2-second.js', '3-third.js'];

let root: string;
let dataDir: string;
let backupsDir: string;
let recipient: string;

beforeAll(async () => {
  ({ recipient } = await generateBackupKey());
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'bm-startup-'));
  dataDir = join(root, 'data');
  backupsDir = join(root, 'backups');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

// A server that has applied `applied` of the known migrations.
function server(applied: string[]) {
  mkdirSync(join(dataDir, 'server-files'), { recursive: true });
  mkdirSync(join(dataDir, 'user-files'));
  const db = new Database(join(dataDir, 'server-files', 'account.sqlite'));
  db.exec('CREATE TABLE files (id TEXT PRIMARY KEY, group_id TEXT)');
  db.close();
  writeFileSync(
    join(dataDir, '.migrate'),
    JSON.stringify({
      lastRun: applied.at(-1),
      migrations: applied.map(title => ({ title, timestamp: 1 })),
    }),
  );
}

function options(env: Record<string, string> = {}) {
  return {
    config: readBackupConfig({
      BACKUP_DIR: backupsDir,
      BACKUP_RECIPIENTS: recipient,
      ...env,
    }),
    layout: defaultLayout(dataDir),
    knownMigrations: KNOWN,
    appVersion: 'test',
  };
}

describe('the backup before migrations', () => {
  it('backs up the server as it was, before a pending migration', async () => {
    server(KNOWN.slice(0, 2));
    const before = readFileSync(
      join(dataDir, 'server-files', 'account.sqlite'),
    );
    const result = await backupBeforeMigrations(options());
    expect(result?.manifest.migrations).toEqual(KNOWN.slice(0, 2));
    // Marked as the way back from schema level 2 to before level 3.
    expect(result?.name).toMatch(
      /^big-money-\d{8}T\d{9}Z-pre-upgrade-2-3\.tar\.gz\.age$/,
    );
    expect(readdirSync(backupsDir)).toEqual([
      result?.name,
      `${result?.name}.sha256`,
    ]);
    // Opened read-only: the database is exactly as it was.
    expect(
      readFileSync(join(dataDir, 'server-files', 'account.sqlite')),
    ).toEqual(before);
  });

  it.each<[string, () => void, Record<string, string>]>([
    ['no migration is pending', () => server(KNOWN), {}],
    ['the server is new', vi.fn(), {}],
    [
      'backups are off for upgrades',
      () => server(KNOWN.slice(0, 1)),
      { BACKUP_BEFORE_MIGRATIONS: 'off' },
    ],
    ['BACKUP=off', () => server(KNOWN.slice(0, 1)), { BACKUP: 'off' }],
    [
      'no backup key is set or saved yet',
      () => server(KNOWN.slice(0, 1)),
      { BACKUP_DIR: '', BACKUP_RECIPIENTS: '' },
    ],
  ])('does nothing when %s', async (_case, setUp, env) => {
    setUp();
    // Nor tells the desktop app it is backing up.
    const onBackingUp = vi.fn();
    await expect(
      backupBeforeMigrations({ ...options(env), onBackingUp }),
    ).resolves.toBeNull();
    expect(existsSync(backupsDir)).toBe(false);
    expect(existsSync(join(dataDir, 'backups'))).toBe(false);
    expect(onBackingUp).not.toHaveBeenCalled();
  });

  it('upgrades without a backup, and says so, when no key is saved yet', async () => {
    server(KNOWN.slice(0, 1));
    const log = vi.fn();
    await expect(
      backupBeforeMigrations({ ...options({ BACKUP_RECIPIENTS: '' }), log }),
    ).resolves.toBeNull();
    expect(log).toHaveBeenCalledWith(
      'Upgrading without a backup first: no backup key is saved yet. The server owner sets one in Settings.',
    );
  });

  it('backs up with the key the app saved, into the data folder, and never backs up that folder', async () => {
    server(KNOWN.slice(0, 2));
    const db = new Database(join(dataDir, 'server-files', 'account.sqlite'));
    applyBackupSettingsSchema(db);
    storeBackupSettings(db, { recipient });
    db.close();
    // An earlier backup already in the default folder.
    mkdirSync(join(dataDir, 'backups'));
    writeFileSync(join(dataDir, 'backups', 'big-money-older.tar.gz.age'), 'x');
    const result = await backupBeforeMigrations(
      options({ BACKUP_DIR: '', BACKUP_RECIPIENTS: '' }),
    );
    expect(readdirSync(join(dataDir, 'backups'))).toContain(result?.name);
    expect(
      result?.manifest.files.filter(file => file.path.includes('backups')),
    ).toEqual([]);
  });

  it('reports a growing total as the backup advances, at most every 10 seconds', async () => {
    server(KNOWN.slice(0, 2));
    const reported: number[] = [];
    // Each step of the backup sees a clock 4 seconds on.
    let clock = 0;
    await backupBeforeMigrations({
      ...options(),
      onProgress: bytes => reported.push(bytes),
      clock: () => (clock += 4_000),
    });
    expect(reported.length).toBeGreaterThan(0);
    for (const [index, bytes] of reported.entries()) {
      if (index > 0) expect(bytes).toBeGreaterThan(reported[index - 1]);
    }
  });

  it('throttles progress, and passes on only a grown total', () => {
    let now = 0;
    const report = vi.fn();
    const progress = throttleProgress(report, () => now);
    progress(100);
    now = 5_000;
    progress(200); // too soon
    now = 10_000;
    progress(200);
    now = 30_000;
    progress(200); // no growth: a stuck backup stays silent
    now = 40_000;
    progress(300);
    expect(report.mock.calls).toEqual([[100], [200], [300]]);
  });

  it('stops the upgrade when the backup fails, and says how to go on', async () => {
    server(KNOWN.slice(0, 2));
    writeFileSync(join(root, 'a-file'), '');
    await expect(
      backupBeforeMigrations(
        options({ BACKUP_DIR: join(root, 'a-file', 'backups') }),
      ),
    ).rejects.toThrow(
      "The backup before this upgrade's migrations failed (ENOTDIR). Nothing was changed. Fix the backup settings, or set BACKUP_BEFORE_MIGRATIONS=off to upgrade without a backup.",
    );
  });
});

describe('plaintext staging at startup', () => {
  it('removes what a crashed backup or restore left, and keeps a recent one', async () => {
    const staging = join(dataDir, '.backup-tmp');
    const oldBackup = join(staging, 'run-crashed');
    const recentBackup = join(staging, 'run-recent');
    const oldRestore = join(dataDir, '.big-money-restore-crashed');
    for (const dir of [oldBackup, recentBackup, oldRestore]) {
      mkdirSync(dir, { recursive: true });
    }
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(oldBackup, twoHoursAgo, twoHoursAgo);
    utimesSync(oldRestore, twoHoursAgo, twoHoursAgo);

    await removeStaleStagingAtStart(dataDir);
    expect(readdirSync(staging)).toEqual(['run-recent']);
    expect(existsSync(oldRestore)).toBe(false);
  });
});
