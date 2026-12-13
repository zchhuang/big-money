import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3';

import { createJobs } from '#jobs/index';
import type { Jobs } from '#jobs/models';
import { applyJobsSchema } from '#jobs/schema';

import { readBackupConfig } from './config';
import { backupHealth } from './health';
import {
  BACKUP_JOB,
  BACKUP_JOB_KEY,
  BACKUP_OWNER,
  backupJob,
  scheduleBackups,
} from './jobs';
import type { BackupJobDeps } from './jobs';
import { generateBackupKey } from './keys';
import { createLocalTarget } from './local-target';
import { defaultLayout } from './models';
import { backupName } from './service';
import { backupBeforeMigrations } from './startup';

// The scheduled backup job through the real job framework, on real SQLite,
// with a clock the test moves.

const HOUR = 60 * 60 * 1000;

let root: string;
let dataDir: string;
let backupsDir: string;
let accountDb: Database.Database;
let jobsDb: Database.Database;
let clock: number;
let jobs: Jobs | undefined;
let recipient: string;

beforeAll(async () => {
  ({ recipient } = await generateBackupKey());
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'bm-backup-jobs-'));
  dataDir = join(root, 'data');
  backupsDir = join(root, 'backups');
  mkdirSync(join(dataDir, 'server-files'), { recursive: true });
  mkdirSync(join(dataDir, 'user-files'));
  // The smallest server a snapshot reads: an account database with budgets.
  accountDb = new Database(join(dataDir, 'server-files', 'account.sqlite'));
  accountDb.exec('CREATE TABLE files (id TEXT PRIMARY KEY, group_id TEXT)');
  jobsDb = new Database(':memory:');
  applyJobsSchema(jobsDb);
  // Saturday 12 December 2026, just before the 03:00 UTC schedule.
  clock = Date.UTC(2026, 11, 12, 2, 59);
});

afterEach(async () => {
  await jobs?.stop({ graceMs: 1_000 });
  jobs = undefined;
  accountDb.close();
  jobsDb.close();
  rmSync(root, { recursive: true, force: true });
});

function env(overrides: Record<string, string> = {}) {
  return readBackupConfig({
    BACKUP_DIR: backupsDir,
    BACKUP_RECIPIENTS: recipient,
    BACKUP_TIMEZONE: 'UTC',
    ...overrides,
  });
}

function startJobs(deps: Partial<BackupJobDeps> = {}) {
  const config = deps.config ?? env();
  const started = createJobs({
    db: jobsDb,
    definitions: [
      backupJob({
        accountDb: () => accountDb,
        layout: defaultLayout(dataDir),
        config,
        target: config.directory ? createLocalTarget(config.directory) : null,
        appVersion: 'test',
        now: () => new Date(clock),
        log: vi.fn(),
        ...deps,
      }),
    ],
    now: () => clock,
    pollMs: 10,
  });
  jobs = started;
  scheduleBackups(started, config);
  started.start();
  return started;
}

function backups() {
  return readdirSync(backupsDir)
    .filter(name => name.endsWith('.age'))
    .sort();
}

async function waitForRuns(started: Jobs, count: number) {
  await vi.waitFor(
    () => {
      const runs = started.listJobs(BACKUP_OWNER, { type: BACKUP_JOB });
      expect(
        runs.filter(run => !['queued', 'running'].includes(run.state)),
      ).toHaveLength(count);
    },
    { timeout: 10_000, interval: 20 },
  );
}

describe('scheduled backups', () => {
  it('back up once at setup, then on the schedule, and report it in /health', async () => {
    const started = startJobs();
    // The first backup runs at once, so the owner sees the setup work.
    await waitForRuns(started, 1);
    expect(backups()).toEqual([backupName(new Date(clock))]);
    expect(backupHealth(started, clock)).toEqual({
      lastSuccessAt: new Date(clock).toISOString(),
      lastFailureAt: null,
      failing: false,
      stale: false,
    });

    // Nothing more before 03:00; then the schedule runs.
    clock = Date.UTC(2026, 11, 12, 3, 0, 1);
    await waitForRuns(started, 2);
    // The setup backup was the same day, so retention keeps only this one.
    expect(backups()).toEqual([backupName(new Date(clock))]);

    // Two days without a backup is stale.
    expect(backupHealth(started, clock + 49 * HOUR).stale).toBe(true);
  });

  it('keep the backup made before an upgrade at 00:30 after the 03:00 run the same day', async () => {
    // The upgrade: one migration pending; startup backs up first.
    writeFileSync(
      join(dataDir, '.migrate'),
      JSON.stringify({
        lastRun: '1-first.js',
        migrations: [{ title: '1-first.js', timestamp: 1 }],
      }),
    );
    const upgrade = await backupBeforeMigrations({
      config: env(),
      layout: defaultLayout(dataDir),
      knownMigrations: ['1-first.js', '2-second.js'],
      appVersion: 'test',
      now: new Date(Date.UTC(2026, 11, 12, 0, 30)),
    });
    expect(upgrade?.name).toContain('-pre-upgrade-1-2');

    // The schedule's first run at 03:00, and a `backup:now`-like second.
    clock = Date.UTC(2026, 11, 12, 3, 0, 1);
    const started = startJobs();
    await waitForRuns(started, 1);
    clock += HOUR;
    started.enqueue(BACKUP_JOB, {
      owner: BACKUP_OWNER,
      payload: {},
      key: BACKUP_JOB_KEY,
    });
    await waitForRuns(started, 2);

    // The day's slot went to the newest scheduled backup; the pre-upgrade
    // one stays, with its checksum.
    expect(backups()).toEqual(
      [upgrade?.name, backupName(new Date(clock))].sort(),
    );
    expect(readdirSync(backupsDir)).toContain(`${upgrade?.name}.sha256`);
  });

  it('prune iCloud placeholders as the backups they stand for, and clear stale partial files', async () => {
    mkdirSync(backupsDir);
    // iCloud moved two backups off this disk, leaving placeholders. One is
    // from earlier today (replaced by today's run), one from yesterday.
    const earlierToday = backupName(new Date(clock - HOUR));
    const yesterday = backupName(new Date(clock - 24 * HOUR));
    const placeholders = [
      `.${earlierToday}.icloud`,
      `.${earlierToday}.sha256.icloud`,
      `.${yesterday}.icloud`,
      `.${yesterday}.sha256.icloud`,
    ];
    for (const file of placeholders) writeFileSync(join(backupsDir, file), '');
    // A run that stopped mid-write two days ago, one writing now, and a
    // hidden file of the owner's.
    const stale = `.${backupName(new Date(clock - 48 * HOUR))}.partial`;
    // (Named a minute earlier than this run's own, which it would collide with.)
    const fresh = `.${backupName(new Date(clock - 60_000))}.sha256.partial`;
    const foreign = '.notes.partial';
    for (const file of [stale, fresh, foreign]) {
      writeFileSync(join(backupsDir, file), 'partial');
    }
    // One that can't be removed (a folder, so the delete fails), named to
    // come first: the sweep goes on past it.
    const stuck = `.${backupName(new Date(clock - 72 * HOUR))}.partial`;
    mkdirSync(join(backupsDir, stuck));
    const twoDaysAgo = new Date(clock - 48 * HOUR);
    utimesSync(join(backupsDir, stale), twoDaysAgo, twoDaysAgo);
    utimesSync(join(backupsDir, foreign), twoDaysAgo, twoDaysAgo);
    utimesSync(join(backupsDir, stuck), twoDaysAgo, twoDaysAgo);
    // A partial file's age is its modified time against the run's clock.
    utimesSync(join(backupsDir, fresh), new Date(clock), new Date(clock));

    const log = vi.fn();
    await waitForRuns(startJobs({ log }), 1);

    const files = readdirSync(backupsDir);
    expect(files).not.toContain(`.${earlierToday}.icloud`);
    expect(files).not.toContain(`.${earlierToday}.sha256.icloud`);
    expect(files).toContain(`.${yesterday}.icloud`);
    expect(files).toContain(`.${yesterday}.sha256.icloud`);
    expect(files).not.toContain(stale);
    expect(files).toContain(stuck);
    expect(files).toContain(fresh);
    expect(files).toContain(foreign);
    expect(log).toHaveBeenCalledWith('Removed 1 old backups');
    expect(log).toHaveBeenCalledWith(
      'Backup starting (schedule 0 3 * * *, time zone UTC)',
    );
  });

  it('prune to the 7/4/12 set and never touch other files in the folder', async () => {
    mkdirSync(backupsDir);
    // A year of daily backups, each with its checksum file, plus the
    // owner's own files.
    const old: string[] = [];
    for (let day = 1; day <= 365; day++) {
      const name = backupName(new Date(clock - day * 24 * HOUR));
      old.push(name);
      writeFileSync(join(backupsDir, name), 'old backup');
      writeFileSync(join(backupsDir, `${name}.sha256`), 'checksum');
    }
    const foreign = [
      'notes.txt',
      'big-money-latest.tar.gz.age',
      'big-money-20261212T030000Z.tar.gz',
    ];
    for (const name of foreign) writeFileSync(join(backupsDir, name), 'mine');

    await waitForRuns(startJobs(), 1);

    const kept = backups().filter(name => !foreign.includes(name));
    // 7 days (today's new backup and the 6 before), 4 weeks (Sundays 6
    // Dec is already a day; then 29 and 22 Nov), 12 months (each month's
    // last backup, December's being today's).
    expect(kept).toHaveLength(7 + 2 + 11);
    expect(kept).toContain(backupName(new Date(clock)));
    expect(kept.filter(name => old.includes(name))).toHaveLength(19);
    // Each kept backup keeps its checksum; each pruned one lost both files.
    const files = readdirSync(backupsDir);
    for (const name of old) {
      expect(files.includes(`${name}.sha256`)).toBe(kept.includes(name));
    }
    for (const name of foreign) expect(files).toContain(name);
  });

  it('fail retryably, saying why without a path, when the folder cannot be written', async () => {
    // BACKUP_DIR names a path under a regular file.
    writeFileSync(join(root, 'a-file'), '');
    const log = vi.fn();
    const started = startJobs({
      config: env({ BACKUP_DIR: join(root, 'a-file', 'backups') }),
      log,
    });
    await vi.waitFor(
      () => {
        const status = started.status(BACKUP_OWNER, BACKUP_JOB, BACKUP_JOB_KEY);
        expect(status.lastError).toEqual({
          code: 'backup.ENOTDIR',
          action: null,
          message: 'The backup could not be written (ENOTDIR).',
        });
        // Queued again, with backoff.
        expect(status.state).toBe('queued');
      },
      { timeout: 10_000, interval: 20 },
    );
    expect(backupHealth(started, clock)).toMatchObject({
      lastSuccessAt: null,
      failing: true,
      stale: true,
    });
    // With alerts off, the log is what the owner has.
    expect(log).toHaveBeenCalledWith(
      "Backup failed (backup.ENOTDIR): The server can't write to the backup folder. It will be tried again.",
    );
  });

  it('stop at once on a missing public key, and tell the owner what to set', async () => {
    const started = startJobs({ config: env({ BACKUP_RECIPIENTS: '' }) });
    await waitForRuns(started, 1);
    const [run] = started.listJobs(BACKUP_OWNER, { type: BACKUP_JOB });
    expect(run.attempts).toBe(1);
    expect(run.lastError).toEqual({
      code: 'backup.no-recipients',
      action: 'configuration',
      message: 'Set BACKUP_RECIPIENTS to your backup public key (age1…).',
    });
    expect(readdirSync(root)).not.toContain('backups');
  });
});
