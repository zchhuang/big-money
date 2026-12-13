import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3';

import { createJobs } from '#jobs/index';
import type { Jobs } from '#jobs/models';
import { applyJobsSchema } from '#jobs/schema';

import { readBackupConfig } from './config';
import { offsiteHealth } from './health';
import { BACKUP_JOB, BACKUP_OWNER, backupJob, scheduleBackups } from './jobs';
import { generateBackupKey } from './keys';
import { createLocalTarget } from './local-target';
import { defaultLayout } from './models';
import {
  downloadOffsiteBackup,
  enqueueOffsite,
  OFFSITE_JOB,
  OFFSITE_OWNER,
  offsiteJob,
} from './offsite';
import { restoreBackup } from './restore';
import { startS3Stub } from './s3-stub';
import type { S3Stub } from './s3-stub';
import { createS3Target } from './s3-target';
import { backupName, createBackup } from './service';

// The off-site copy (W8.2 M3) through the real job framework, on real SQLite
// and real backups, against an S3 stub that checks signatures.

const HOUR = 60 * 60 * 1000;
// A made-up secret, so the tests can look for it everywhere it must not be.
const SECRET = 'fixture-secret-0f3a9c';
const CREDENTIALS = {
  accessKeyId: 'fixture-key-id',
  secretAccessKey: SECRET,
  region: 'us-west-004',
};
const BUCKET = 'demo-big-money-backups';

let root: string;
let dataDir: string;
let backupsDir: string;
let accountDb: Database.Database;
let jobsDb: Database.Database;
let clock: number;
let jobs: Jobs | undefined;
let stub: S3Stub;
let recipient: string;
let identity: string;
let log: ReturnType<typeof vi.fn<(message: string) => void>>;

beforeAll(async () => {
  ({ recipient, identity } = await generateBackupKey());
});

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'bm-offsite-'));
  dataDir = join(root, 'data');
  backupsDir = join(root, 'backups');
  mkdirSync(join(dataDir, 'server-files'), { recursive: true });
  mkdirSync(join(dataDir, 'user-files'));
  accountDb = new Database(join(dataDir, 'server-files', 'account.sqlite'));
  accountDb.exec(
    'CREATE TABLE files (id TEXT PRIMARY KEY, group_id TEXT, deleted INTEGER DEFAULT 0)',
  );
  jobsDb = new Database(':memory:');
  applyJobsSchema(jobsDb);
  clock = Date.UTC(2026, 11, 12, 3, 0, 1);
  stub = await startS3Stub(BUCKET, CREDENTIALS);
  log = vi.fn<(message: string) => void>();
});

afterEach(async () => {
  await jobs?.stop({ graceMs: 1_000 });
  jobs = undefined;
  await stub.close();
  accountDb.close();
  jobsDb.close();
  rmSync(root, { recursive: true, force: true });
});

function offsiteTarget() {
  return createS3Target({
    endpoint: new URL(stub.endpoint),
    bucket: BUCKET,
    ...CREDENTIALS,
  });
}

function startJobs() {
  const config = readBackupConfig({
    BACKUP_DIR: backupsDir,
    BACKUP_RECIPIENTS: recipient,
    BACKUP_TIMEZONE: 'UTC',
  });
  const local = createLocalTarget(backupsDir);
  const offsite = offsiteTarget();
  let started: Jobs | undefined;
  started = createJobs({
    db: jobsDb,
    definitions: [
      backupJob({
        accountDb: () => accountDb,
        layout: defaultLayout(dataDir),
        config,
        target: local,
        appVersion: 'test',
        now: () => new Date(clock),
        log,
        offsite,
        onWritten: () => started && enqueueOffsite(started),
      }),
      offsiteJob({ local, offsite, now: () => new Date(clock), log }),
    ],
    now: () => clock,
    pollMs: 10,
  });
  jobs = started;
  scheduleBackups(started, config, log);
  started.start();
  return started;
}

async function waitForSettled(started: Jobs, type: string, count: number) {
  await vi.waitFor(
    () => {
      const runs = started.listJobs(
        type === BACKUP_JOB ? BACKUP_OWNER : OFFSITE_OWNER,
        { type },
      );
      expect(
        runs.filter(run => !['queued', 'running'].includes(run.state)),
      ).toHaveLength(count);
    },
    { timeout: 10_000, interval: 20 },
  );
}

function localBackups() {
  return readdirSync(backupsDir)
    .filter(name => name.endsWith('.age'))
    .sort();
}

function sha256(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function writeLocalBackup(
  at: Date,
  upgrade?: { from: string; to: string },
) {
  return createBackup({
    accountDb,
    layout: defaultLayout(dataDir),
    recipients: [recipient],
    target: createLocalTarget(backupsDir),
    appVersion: 'test',
    now: at,
    ...(upgrade ? { upgrade } : {}),
  });
}

describe('the off-site copy', () => {
  it('follows each backup as its own job, with the same checksum file', async () => {
    const started = startJobs();
    await waitForSettled(started, OFFSITE_JOB, 1);
    const [name] = localBackups();
    expect([...stub.objects.keys()].sort()).toEqual([name, `${name}.sha256`]);
    expect(stub.objects.get(name)).toEqual(
      readFileSync(join(backupsDir, name)),
    );
    expect(stub.objects.get(`${name}.sha256`)?.toString()).toBe(
      readFileSync(join(backupsDir, `${name}.sha256`), 'utf8'),
    );
    expect(log).toHaveBeenCalledWith(`Off-site copy uploaded: ${name}`);
    expect(offsiteHealth(started)).toMatchObject({ failing: false });
  });

  it('uploads the backup made before an upgrade, and keeps it apart from the days', async () => {
    // Startup's backup, written before the job system started; then the
    // first run after start uploads it.
    const upgrade = await writeLocalBackup(new Date(clock - 2 * HOUR), {
      from: '1',
      to: '2',
    });
    const started = startJobs();
    await waitForSettled(started, OFFSITE_JOB, 1);
    expect(stub.objects.has(upgrade.name)).toBe(true);
    expect(localBackups()).toContain(upgrade.name);
  });

  it('prunes the bucket to what retention keeps, and never touches other keys', async () => {
    // A year of daily backups already off-site, and the owner's own file.
    for (let day = 1; day <= 365; day++) {
      const old = backupName(new Date(clock - day * 24 * HOUR));
      stub.objects.set(old, Buffer.from('old'));
      stub.objects.set(`${old}.sha256`, Buffer.from('old'));
    }
    stub.objects.set('notes.txt', Buffer.from('mine'));
    const started = startJobs();
    await waitForSettled(started, OFFSITE_JOB, 1);
    const kept = [...stub.objects.keys()].filter(key => key.endsWith('.age'));
    // 7 days, 2 more weeks, 11 more months: as in BACKUP_DIR.
    expect(kept).toHaveLength(7 + 2 + 11);
    expect(stub.objects.has('notes.txt')).toBe(true);
  });

  it('keeps old backups off-site, and succeeds, when the key may not delete', async () => {
    // Two from one old day: retention keeps the later, so the earlier goes.
    const old = backupName(new Date(clock - 30 * 24 * HOUR - HOUR));
    const later = backupName(new Date(clock - 30 * 24 * HOUR));
    stub.objects.set(old, Buffer.from('old'));
    stub.objects.set(later, Buffer.from('later'));
    stub.denyDelete = true;
    const started = startJobs();
    await waitForSettled(started, OFFSITE_JOB, 1);
    const [run] = started.listJobs(OFFSITE_OWNER, { type: OFFSITE_JOB });
    expect(run.state).toBe('succeeded');
    expect(stub.objects.has(old)).toBe(true);
    expect(log).toHaveBeenCalledWith(
      'Off-site: the bucket refused to delete 1 old backups (offsite.delete-denied); they stay there.',
    );
  });

  it('retries an unreachable bucket without holding the backup, and says so', async () => {
    stub.failWith = 503;
    const started = startJobs();
    await waitForSettled(started, BACKUP_JOB, 1);
    await vi.waitFor(
      () => {
        const [run] = started.listJobs(OFFSITE_OWNER, { type: OFFSITE_JOB });
        expect(run?.lastError?.code).toBe('backup.offsite-503');
      },
      { timeout: 10_000, interval: 20 },
    );
    // The backup itself succeeded and is on disk.
    const [backup] = started.listJobs(BACKUP_OWNER, { type: BACKUP_JOB });
    expect(backup.state).toBe('succeeded');
    expect(localBackups()).toHaveLength(1);
    expect(offsiteHealth(started).failing).toBe(true);
    expect(log).toHaveBeenCalledWith(
      'Off-site copy failed (backup.offsite-503). The local backups are fine. It will be tried again.',
    );
    // Once the bucket is back, the retry uploads it.
    stub.failWith = null;
    clock += HOUR;
    await waitForSettled(started, OFFSITE_JOB, 1);
    expect(stub.objects.has(localBackups()[0])).toBe(true);
  });

  it('never puts the secret in a log, a job error or /health', async () => {
    const consoleLines: string[] = [];
    for (const method of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => {
        consoleLines.push(args.map(String).join(' '));
      });
    }
    // A refused key (permanent), then a failing bucket.
    stub.failWith = 403;
    const started = startJobs();
    await waitForSettled(started, OFFSITE_JOB, 1);
    stub.failWith = 500;
    enqueueOffsite(started);
    await vi.waitFor(
      () =>
        expect(
          started.listJobs(OFFSITE_OWNER, { type: OFFSITE_JOB }).length,
        ).toBe(2),
      { timeout: 10_000, interval: 20 },
    );
    const seen = JSON.stringify({
      log: log.mock.calls,
      consoleLines,
      runs: started.listJobs(OFFSITE_OWNER, { type: OFFSITE_JOB }),
      status: started.status(OFFSITE_OWNER, OFFSITE_JOB, 'backups:offsite'),
      health: offsiteHealth(started),
      requests: stub.requests,
    });
    expect(seen).toContain('backup.offsite-denied');
    expect(seen).not.toContain(SECRET);
    vi.restoreAllMocks();
  });
});

describe('a restore from off-site', () => {
  it('restores a backup it downloads, by name or as the latest', async () => {
    const written = await writeLocalBackup(new Date(clock));
    const offsite = offsiteTarget();
    await offsite.putFile(
      written.name,
      join(backupsDir, written.name),
      written.sha256,
    );
    const downloads = join(root, 'downloads');
    mkdirSync(downloads);
    const archive = await downloadOffsiteBackup(offsite, 'latest', downloads);
    expect(archive).toBe(join(downloads, written.name));
    const report = await restoreBackup({
      archive,
      identities: [identity],
      vaultKey: null,
      dryRun: true,
      knownMigrations: [],
    });
    expect(report.manifest.createdAt).toBe(new Date(clock).toISOString());
  });

  it('refuses a swapped backup even when its checksum file was swapped to match', async () => {
    const written = await writeLocalBackup(new Date(clock));
    const offsite = offsiteTarget();
    await offsite.putFile(
      written.name,
      join(backupsDir, written.name),
      written.sha256,
    );
    // Someone who can write the bucket changes the ciphertext and rewrites
    // the checksum file to agree with it.
    const tampered = Buffer.from(stub.objects.get(written.name) ?? []);
    tampered[tampered.length - 20] ^= 0xff;
    stub.objects.set(written.name, tampered);
    stub.objects.set(
      `${written.name}.sha256`,
      Buffer.from(`${sha256(tampered)}  ${written.name}\n`),
    );
    const downloads = join(root, 'downloads');
    mkdirSync(downloads);
    const archive = await downloadOffsiteBackup(
      offsite,
      written.name,
      downloads,
    );
    // The checksum agrees, so only age's authentication can catch it.
    expect(readFileSync(`${archive}.sha256`, 'utf8')).toContain(
      sha256(tampered),
    );
    await expect(
      restoreBackup({
        archive,
        identities: [identity],
        vaultKey: null,
        dryRun: true,
        knownMigrations: [],
      }),
    ).rejects.toMatchObject({ code: 'damaged-archive' });
  });

  it('says a backup is not there, or the bucket cannot be reached', async () => {
    const downloads = join(root, 'downloads');
    mkdirSync(downloads);
    const offsite = offsiteTarget();
    await expect(
      downloadOffsiteBackup(offsite, 'latest', downloads),
    ).rejects.toMatchObject({ code: 'offsite-missing' });
    await expect(
      downloadOffsiteBackup(offsite, backupName(new Date(clock)), downloads),
    ).rejects.toMatchObject({ code: 'offsite-missing' });
    stub.failWith = 503;
    await expect(
      downloadOffsiteBackup(offsite, backupName(new Date(clock)), downloads),
    ).rejects.toMatchObject({ code: 'offsite-unavailable' });
  });
});
