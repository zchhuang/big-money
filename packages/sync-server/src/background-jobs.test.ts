import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
import { readBackupConfig } from '#backups/config';
import { generateBackupKey } from '#backups/keys';
import { createLocalTarget } from '#backups/local-target';
import { defaultLayout } from '#backups/models';
import { enqueueOffsite } from '#backups/offsite';
import { startS3Stub } from '#backups/s3-stub';
import { createS3Target } from '#backups/s3-target';
import { createBackup } from '#backups/service';
import {
  readStoredBackupSettings,
  resolveBackupSetup,
  saveBackupKey,
  storeBackupSettings,
} from '#backups/settings';
import {
  connectorRefreshJob,
  enqueueRefresh,
  scheduleRefresh,
} from '#connectors/refresh';
import { createJobs } from '#jobs/index';
import {
  hasRegisteredJobs,
  resetServerJobsForTests,
  stopServerJobs,
} from '#jobs/runtime';
import { applyJobsSchema } from '#jobs/schema';
import { createPlaidRuntime } from '#plaid/router';
import { applyPlaidSchema } from '#plaid/schema';
import { createPlaidStore } from '#plaid/store';
import { createVault } from '#plaid/vault';

import {
  createAlertDelivery,
  createAlertStore,
  enqueueEvaluation,
} from './alerts/index';
import {
  backupSetupChanged,
  scheduleConnectionRefreshes,
  startBackgroundJobs,
} from './background-jobs';
import { createProfileService } from './profiles/service';
import { addPerson, createOwnerTables } from './profiles/testing';

beforeEach(() => resetServerJobsForTests());
afterEach(async () => {
  await stopServerJobs(100);
  resetServerJobsForTests();
  // Backup jobs and their alerts are server-wide: leave none for the next test.
  getAccountDb().db.exec(`
    DELETE FROM job_runs WHERE job_id IN (SELECT id FROM jobs WHERE type IN ('backups.run', 'backups.offsite'));
    DELETE FROM jobs WHERE type IN ('backups.run', 'backups.offsite');
    DELETE FROM job_schedules WHERE type = 'backups.run';
    DELETE FROM alerts WHERE type IN ('backup.attention', 'backup.key-changed');
  `);
});

function backupDeps(root: string, recipient: string) {
  return {
    accountDb: () => getAccountDb().db,
    layout: defaultLayout(join(root, 'data')),
    config: readBackupConfig({
      BACKUP_DIR: join(root, 'backups'),
      BACKUP_RECIPIENTS: recipient,
    }),
    target: createLocalTarget(join(root, 'backups')),
    appVersion: 'test',
    log: vi.fn(),
  };
}

function plaidRuntime() {
  return createPlaidRuntime({
    PLAID_ENABLED: 'true',
    PLAID_CLIENT_ID: 'test-id',
    PLAID_SECRET: 'test-secret',
    PLAID_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  });
}

describe('background job registration at startup', () => {
  it("refuses a disabled owner's refresh before collecting, and runs an enabled owner's", async () => {
    const db = getAccountDb().db;
    const profiles = createProfileService(db);
    const disabledUser = `disabled-${randomUUID()}`;
    db.prepare(
      "INSERT INTO users (id, user_name, display_name, enabled, owner, role) VALUES (?, ?, ?, 1, 0, 'BASIC')",
    ).run(disabledUser, disabledUser, disabledUser);
    try {
      const disabled = profiles.ensurePersonalProfile(disabledUser);
      db.prepare('UPDATE users SET enabled = 0 WHERE id = ?').run(disabledUser);
      const enabled = profiles.ensurePersonalProfile('genericAdmin');

      const started = startBackgroundJobs(db, plaidRuntime());
      if (!started) throw new Error('jobs expected with Plaid on');
      const jobs = started;
      async function refresh(profileId: string) {
        const owner = { kind: 'profile', id: profileId } as const;
        const { jobId } = enqueueRefresh(jobs, profileId, {
          provider: 'plaid',
          connectionId: `item-${randomUUID()}`,
        });
        const { timedOut, job } = await jobs.waitFor(jobId, owner, {
          timeoutMs: 5_000,
        });
        expect(timedOut).toBe(false);
        return job?.lastError?.code;
      }
      // Without the owner check the Plaid connector would run for both.
      expect(await refresh(disabled)).toBe('OWNER_INACTIVE');
      // The enabled owner's job reaches the connector, which has no such Item.
      expect(await refresh(enabled)).toBe('PLAID_ITEM_NOT_FOUND');
    } finally {
      db.prepare(
        'DELETE FROM profiles WHERE id IN (SELECT profile_id FROM profile_members WHERE user_id = ?)',
      ).run(disabledUser);
      db.prepare('DELETE FROM users WHERE id = ?').run(disabledUser);
    }
  });

  it('registers no job type when Plaid and backups are off, so the server runs as stock Actual', () => {
    expect(startBackgroundJobs(getAccountDb().db, null, null)).toBeNull();
    expect(hasRegisteredJobs()).toBe(false);
  });

  it('copies backups off-site at start and after each backup, when a bucket is set', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-jobs-offsite-'));
    const credentials = {
      accessKeyId: 'fixture-key-id',
      secretAccessKey: 'fixture-secret-0f3a9c',
      region: 'us-west-004',
    };
    const stub = await startS3Stub('demo-big-money-backups', credentials);
    try {
      const { recipient } = await generateBackupKey();
      const deps = backupDeps(root, recipient);
      // The backup written before an upgrade, before jobs start.
      const early = await createBackup({
        accountDb: getAccountDb().db,
        layout: deps.layout,
        recipients: [recipient],
        target: deps.target,
        appVersion: 'test',
        upgrade: { from: '1', to: '2' },
      });
      const jobs = startBackgroundJobs(getAccountDb().db, null, {
        ...deps,
        offsite: createS3Target({
          endpoint: new URL(stub.endpoint),
          bucket: 'demo-big-money-backups',
          ...credentials,
        }),
      });
      if (!jobs) throw new Error('jobs expected with backups on');
      expect(jobs.health().types).toEqual(['backups.offsite', 'backups.run']);
      // The first scheduled backup, then its copy, join the early one.
      await vi.waitFor(
        () => {
          const names = [...stub.objects.keys()].filter(key =>
            key.endsWith('.age'),
          );
          expect(names).toContain(early.name);
          expect(names).toHaveLength(2);
        },
        { timeout: 10_000, interval: 20 },
      );
    } finally {
      await stopServerJobs(1_000);
      await stub.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('copies nothing off-site while the owner has turned backups off', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-jobs-offsite-off-'));
    const db = getAccountDb().db;
    const credentials = {
      accessKeyId: 'fixture-key-id',
      secretAccessKey: 'fixture-secret-0f3a9c',
      region: 'us-west-004',
    };
    const stub = await startS3Stub('demo-big-money-backups', credentials);
    try {
      const { recipient } = await generateBackupKey();
      const deps = backupDeps(root, recipient);
      // A backup from before they were turned off.
      await createBackup({
        accountDb: db,
        layout: deps.layout,
        recipients: [recipient],
        target: deps.target,
        appVersion: 'test',
        upgrade: { from: '1', to: '2' },
      });
      storeBackupSettings(db, { enabled: false });
      const setup = () =>
        resolveBackupSetup(
          deps.config,
          readStoredBackupSettings(db),
          join(root, 'data'),
        );
      const jobs = startBackgroundJobs(db, null, {
        ...deps,
        setup,
        offsite: createS3Target({
          endpoint: new URL(stub.endpoint),
          bucket: 'demo-big-money-backups',
          ...credentials,
        }),
      });
      if (!jobs) throw new Error('jobs expected with a bucket set');
      // Not queued at start…
      expect(
        jobs.listJobs({ kind: 'system' }, { type: 'backups.offsite' }),
      ).toEqual([]);
      // …and a run queued before the switch copies nothing.
      enqueueOffsite(jobs);
      await vi.waitFor(
        () => {
          const [run] = jobs.listJobs(
            { kind: 'system' },
            { type: 'backups.offsite' },
          );
          expect(run?.state).toBe('succeeded');
        },
        { timeout: 10_000, interval: 20 },
      );
      expect(stub.requests).toEqual([]);
    } finally {
      await stopServerJobs(1_000);
      await stub.close();
      db.exec('DELETE FROM backup_settings');
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('backs up by default once the owner saves a key, and stops when turned off', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-jobs-default-'));
    const dataDir = join(root, 'data');
    const db = getAccountDb().db;
    db.exec('DELETE FROM backup_settings');
    try {
      // No BACKUP_DIR, no BACKUP_RECIPIENTS: on, into the data folder.
      const config = readBackupConfig({});
      const setup = () =>
        resolveBackupSetup(config, readStoredBackupSettings(db), dataDir);
      const deps = {
        ...backupDeps(root, ''),
        config,
        target: createLocalTarget(setup().config.directory),
        setup,
      };
      const jobs = startBackgroundJobs(db, null, deps);
      if (!jobs) throw new Error('jobs expected: backups are on by default');
      // No key yet: nothing can be encrypted, so nothing is scheduled.
      expect(jobs.listSchedules('backups.run')).toEqual([]);

      storeBackupSettings(db, {
        recipient: (await generateBackupKey()).recipient,
      });
      backupSetupChanged();
      expect(jobs.listSchedules('backups.run')).toHaveLength(1);
      await vi.waitFor(
        () =>
          expect(
            readdirSync(join(dataDir, 'backups')).filter(name =>
              name.endsWith('.age'),
            ),
          ).toHaveLength(1),
        { timeout: 10_000, interval: 20 },
      );

      storeBackupSettings(db, { enabled: false });
      backupSetupChanged();
      expect(jobs.listSchedules('backups.run')).toEqual([]);
    } finally {
      db.exec('DELETE FROM backup_settings');
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('runs backups without Plaid, and drops their schedule once they are turned off', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-jobs-backups-'));
    try {
      const jobs = startBackgroundJobs(
        getAccountDb().db,
        null,
        backupDeps(root, (await generateBackupKey()).recipient),
      );
      if (!jobs) throw new Error('jobs expected with backups on');
      expect(jobs.health().types).toEqual(['backups.run']);
      expect(jobs.listSchedules('backups.run')).toEqual([
        {
          id: 'backups.scheduled',
          owner: { kind: 'system' },
          key: 'backups:server',
        },
      ]);

      await stopServerJobs(1_000);
      resetServerJobsForTests();
      const withPlaidOnly = startBackgroundJobs(
        getAccountDb().db,
        plaidRuntime(),
        null,
      );
      expect(withPlaidOnly?.listSchedules('backups.run')).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('alerts the server owner, and no one else, when a backup fails for good, and resolves it after the next backup', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-jobs-backup-alert-'));
    const db = getAccountDb().db;
    const profiles = createProfileService(db);
    // The admin is the server's only owner here. Other owners in the shared
    // test database are marked 2 meanwhile, and put back after.
    db.prepare(
      "UPDATE users SET owner = 2 WHERE owner = 1 AND id <> 'genericAdmin'",
    ).run();
    db.prepare("UPDATE users SET owner = 1 WHERE id = 'genericAdmin'").run();
    const ownerProfile = profiles.ensurePersonalProfile('genericAdmin');
    const otherProfile = profiles.ensurePersonalProfile('genericUser');
    const plaid = plaidRuntime();
    if (!plaid) throw new Error('Plaid expected on');
    const vault = createVault(plaid.config.encryptionKey);
    try {
      // No public key: the run fails at once, for good.
      const jobs = startBackgroundJobs(db, plaid, backupDeps(root, ''));
      if (!jobs) throw new Error('jobs expected');
      await vi.waitFor(
        () => {
          const inbox = createAlertStore(db, vault, ownerProfile).list(
            'genericAdmin',
            Date.now(),
          );
          expect(inbox.alerts).toEqual([
            expect.objectContaining({
              type: 'backup.attention',
              severity: 'action',
              state: 'open',
              payload: {
                reason: 'failed',
                lastSuccessAt: null,
                lastFailureAt: expect.any(String),
                code: 'key',
              },
            }),
          ]);
        },
        { timeout: 10_000, interval: 50 },
      );
      // Another profile's evaluation says nothing about backups.
      const { jobId } = jobs.enqueue('alerts.evaluate', {
        owner: { kind: 'profile', id: otherProfile },
        payload: {},
      });
      const evaluated = await jobs.waitFor(
        jobId,
        { kind: 'profile', id: otherProfile },
        { timeoutMs: 5_000 },
      );
      expect(evaluated.job?.state).toBe('succeeded');
      expect(
        createAlertStore(db, vault, otherProfile)
          .list('genericUser', Date.now())
          .alerts.filter(alert => alert.type === 'backup.attention'),
      ).toEqual([]);

      // The owner sets the key and restarts: the next backup resolves it.
      await stopServerJobs(1_000);
      resetServerJobsForTests();
      startBackgroundJobs(
        db,
        plaid,
        backupDeps(root, (await generateBackupKey()).recipient),
      );
      await vi.waitFor(
        () => {
          expect(
            createAlertStore(db, vault, ownerProfile)
              .list('genericAdmin', Date.now())
              .alerts.map(({ type, state }) => ({ type, state })),
          ).toEqual([{ type: 'backup.attention', state: 'resolved' }]);
        },
        { timeout: 10_000, interval: 50 },
      );
    } finally {
      db.prepare('UPDATE users SET owner = 1 WHERE owner = 2').run();
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('alerts the owner about backups without Plaid, once the vault key is set, and says when the key changed', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-jobs-backup-noplaid-'));
    const dataDir = join(root, 'data');
    const db = getAccountDb().db;
    db.exec('DELETE FROM backup_settings');
    const profiles = createProfileService(db);
    db.prepare(
      "UPDATE users SET owner = 2 WHERE owner = 1 AND id <> 'genericAdmin'",
    ).run();
    db.prepare("UPDATE users SET owner = 1 WHERE id = 'genericAdmin'").run();
    const ownerProfile = profiles.ensurePersonalProfile('genericAdmin');
    const vaultKey = randomBytes(32);
    vi.stubEnv('PLAID_ENABLED', '');
    vi.stubEnv('PLAID_ENCRYPTION_KEY', vaultKey.toString('base64'));
    const vault = createVault(vaultKey);
    const inbox = () =>
      createAlertStore(db, vault, ownerProfile)
        .list('genericAdmin', Date.now())
        .alerts.filter(alert => alert.state === 'open')
        .map(({ type, severity, payload }) => ({ type, severity, payload }));
    try {
      // On by default, no key yet, and no Plaid.
      const config = readBackupConfig({});
      const setup = () =>
        resolveBackupSetup(config, readStoredBackupSettings(db), dataDir);
      const jobs = startBackgroundJobs(db, null, {
        ...backupDeps(root, ''),
        config,
        target: createLocalTarget(setup().config.directory),
        setup,
      });
      if (!jobs) throw new Error('jobs expected');
      expect(jobs.health().types).toContain('alerts.evaluate');
      enqueueEvaluation(jobs, ownerProfile);
      await vi.waitFor(
        () =>
          expect(inbox()).toEqual([
            expect.objectContaining({
              type: 'backup.attention',
              payload: expect.objectContaining({ reason: 'no-key' }),
            }),
          ]),
        { timeout: 10_000, interval: 50 },
      );

      // The owner saves a key, then replaces it.
      saveBackupKey(db, (await generateBackupKey()).recipient);
      // An hour ago: within the week the event is reported.
      const changedAt = new Date(Date.now() - 3_600_000);
      saveBackupKey(db, (await generateBackupKey()).recipient, changedAt);
      backupSetupChanged();
      await vi.waitFor(
        () =>
          expect(inbox()).toContainEqual({
            type: 'backup.key-changed',
            severity: 'info',
            payload: { changedAt: changedAt.toISOString() },
          }),
        { timeout: 10_000, interval: 50 },
      );

      // A phone that stopped is told without Plaid too.
      const { channel } = createAlertDelivery(db, vault, ownerProfile, {
        enqueue: () => undefined,
        onChannelGone: () => undefined,
      }).create('genericAdmin', {
        target: 'DEVICEJOBS1',
        label: 'Fixture Phone',
        appUrl: 'https://bm.test',
      });
      db.prepare("UPDATE alert_channels SET state = 'gone' WHERE id = ?").run(
        channel.id,
      );
      enqueueEvaluation(jobs, ownerProfile);
      await vi.waitFor(
        () =>
          expect(inbox()).toContainEqual({
            type: 'channel.push_stopped',
            severity: 'warning',
            payload: {
              channelId: channel.id,
              userId: 'genericAdmin',
              label: 'Fixture Phone',
            },
          }),
        { timeout: 10_000, interval: 50 },
      );
    } finally {
      await stopServerJobs(1_000);
      vi.unstubAllEnvs();
      db.exec('DELETE FROM backup_settings; DELETE FROM alert_channels');
      db.prepare('UPDATE users SET owner = 1 WHERE owner = 2').run();
      rmSync(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('raises no backup alert, and warns on each run, when the owner has no personal profile', async () => {
    const root = mkdtempSync(join(tmpdir(), 'bm-jobs-backup-noowner-'));
    const db = getAccountDb().db;
    const plaid = plaidRuntime();
    if (!plaid) throw new Error('Plaid expected on');
    // An owner without a personal profile: here, by having no owner at all.
    // The owners are marked 2 meanwhile, and put back after.
    db.prepare('UPDATE users SET owner = 2 WHERE owner = 1').run();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const deps = backupDeps(root, '');
      startBackgroundJobs(db, plaid, deps);
      await vi.waitFor(
        () => {
          expect(warn).toHaveBeenCalledWith(
            'Backup alerts: the server owner has no personal profile yet, so no backup alert was raised.',
          );
        },
        { timeout: 10_000, interval: 50 },
      );
      // The run itself still says what failed.
      expect(deps.log).toHaveBeenCalledWith(
        'Backup failed (backup.no-recipients): The backup key is missing or not valid. Fix the setting and restart the server.',
      );
      expect(
        db
          .prepare(
            "SELECT COUNT(*) AS n FROM alerts WHERE type = 'backup.attention'",
          )
          .get(),
      ).toEqual({ n: 0 });
    } finally {
      warn.mockRestore();
      db.prepare('UPDATE users SET owner = 1 WHERE owner = 2').run();
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('schedules every Item of this environment at startup and stops the others', () => {
    const db = new Database(':memory:');
    try {
      db.pragma('foreign_keys = ON');
      createOwnerTables(db);
      const profileId = randomUUID();
      addPerson(db, 'person', profileId);
      applyPlaidSchema(db);
      applyJobsSchema(db);
      const key = randomBytes(32);
      const sandbox = createPlaidStore(db, key, 'sandbox');
      for (const [store, item] of [
        [sandbox, 'item-a'],
        [sandbox, 'item-b'],
        [createPlaidStore(db, key, 'production'), 'item-production'],
      ] as const) {
        store.saveItem(profileId, item, 'access-fixture', { item_id: item });
      }
      const jobs = createJobs({
        db,
        definitions: [connectorRefreshJob(() => null)],
      });
      const owner = { kind: 'profile', id: profileId } as const;
      // Left from when the server ran against Production, and an Item no
      // longer stored. A queued refresh of each must not run either.
      const leftover = ['item-production', 'item-gone'].map(item => {
        const payload = { provider: 'plaid', connectionId: item };
        scheduleRefresh(jobs, profileId, payload);
        return enqueueRefresh(jobs, profileId, payload).jobId;
      });
      const kept = enqueueRefresh(jobs, profileId, {
        provider: 'plaid',
        connectionId: 'item-a',
      }).jobId;
      // Another provider's schedules are not Plaid's to reconcile.
      scheduleRefresh(jobs, profileId, {
        provider: 'fixture',
        connectionId: 'conn-1',
      });
      scheduleConnectionRefreshes(jobs, sandbox);
      const next = (item: string) =>
        jobs.status(owner, 'connectors.refresh', `plaid:${item}`).nextRunAt;
      expect(next('item-a')).toEqual(expect.any(String));
      expect(next('item-b')).toEqual(expect.any(String));
      expect(next('item-production')).toBeNull();
      expect(next('item-gone')).toBeNull();
      expect(
        jobs.status(owner, 'connectors.refresh', 'fixture:conn-1').nextRunAt,
      ).toEqual(expect.any(String));
      expect(leftover.map(id => jobs.getJob(id, owner)?.state)).toEqual([
        'cancelled',
        'cancelled',
      ]);
      expect(jobs.getJob(kept, owner)?.state).toBe('queued');
    } finally {
      db.close();
    }
  });
});
