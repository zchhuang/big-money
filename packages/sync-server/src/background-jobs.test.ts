import { randomBytes, randomUUID } from 'node:crypto';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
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

import {
  scheduleConnectionRefreshes,
  startBackgroundJobs,
} from './background-jobs';
import { createProfileService } from './profiles/service';
import { addPerson, createOwnerTables } from './profiles/testing';

beforeEach(() => resetServerJobsForTests());
afterEach(async () => {
  await stopServerJobs(100);
  resetServerJobsForTests();
});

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

  it('registers no job type when Plaid is off, so the server runs as stock Actual', () => {
    expect(startBackgroundJobs(getAccountDb().db, null)).toBeNull();
    expect(hasRegisteredJobs()).toBe(false);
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
