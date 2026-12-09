import { randomUUID } from 'node:crypto';

import { afterEach, describe, expect, it } from 'vitest';

import { getAccountDb } from '#account-db';
import {
  registerJob,
  resetServerJobsForTests,
  startServerJobs,
  stopServerJobs,
} from '#jobs/runtime';
import { createProfileService } from '#profiles/service';

import { deleteUser } from './user-service';

afterEach(async () => {
  await stopServerJobs(0);
  resetServerJobsForTests();
});

function createPerson() {
  const userId = `delete-${randomUUID()}`;
  getAccountDb().mutate(
    "INSERT INTO users (id, user_name, display_name, enabled, owner, role) VALUES (?, ?, ?, 1, 0, 'BASIC')",
    [userId, userId, userId],
  );
  return {
    userId,
    profileId: createProfileService(getAccountDb().db).ensurePersonalProfile(
      userId,
    ),
  };
}

describe('deleting a user', () => {
  it("deletes their personal profile and cancels its jobs, and leaves another person's alone", () => {
    registerJob({
      type: 'test.profile-refresh',
      parsePayload: raw => raw,
      // Scheduled an hour ahead, so it never runs in this test.
      run: async () => {
        throw new Error('not expected to run');
      },
    });
    const jobs = startServerJobs(getAccountDb().db);
    const later = Date.now() + 3_600_000;
    const gone = createPerson();
    const kept = createPerson();
    const [goneJob, keptJob] = [gone, kept].map(
      person =>
        jobs.enqueue('test.profile-refresh', {
          owner: { kind: 'profile', id: person.profileId },
          payload: {},
          runAt: later,
        }).jobId,
    );

    expect(deleteUser(gone.userId)).toBe(1);

    const profile = (id: string) =>
      getAccountDb().first('SELECT id FROM profiles WHERE id = ?', [id]);
    expect(profile(gone.profileId)).toBeNull();
    expect(profile(kept.profileId)).toEqual({ id: kept.profileId });
    expect(
      jobs.getJob(goneJob, { kind: 'profile', id: gone.profileId })?.state,
    ).toBe('cancelled');
    expect(
      jobs.getJob(keptJob, { kind: 'profile', id: kept.profileId })?.state,
    ).toBe('queued');
    deleteUser(kept.userId);
  });
});
