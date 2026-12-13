import type { Jobs } from '#jobs/models';

import { readBackupConfig } from './config';
import { backupStatusHealth } from './health';
import { BACKUP_JOB, BACKUP_JOB_KEY, BACKUP_OWNER } from './jobs';
import { createOffsiteReport } from './offsite';
import { resolveBackupSetup } from './settings';

function setup(
  env: NodeJS.ProcessEnv,
  recipient: string | null = 'age1fixture',
  enabled = true,
) {
  return resolveBackupSetup(
    readBackupConfig(env),
    { enabled, recipient, keyChangedAt: null },
    '/data',
  );
}

const NOW = Date.parse('2026-12-01T12:00:00.000Z');

// Job statuses: the backup job last succeeded at `lastSuccessAt`; nothing
// else has run.
function jobsWith(lastSuccessAt: string): Pick<Jobs, 'status'> {
  return {
    status: (owner, type, key) => ({
      state: null,
      lastSuccessAt:
        owner === BACKUP_OWNER && type === BACKUP_JOB && key === BACKUP_JOB_KEY
          ? lastSuccessAt
          : null,
      lastFailureAt: null,
      lastError: null,
      nextRunAt: null,
    }),
  };
}

describe('what the unauthenticated /health says of backups', () => {
  it('leaves backups out when they are off, by the app or BACKUP=off', () => {
    expect(backupStatusHealth(null, null, null)).toBeNull();
    expect(
      backupStatusHealth(setup({}, 'age1fixture', false), null, null),
    ).toBeNull();
    expect(backupStatusHealth(setup({ BACKUP: 'off' }), null, null)).toBeNull();
  });

  it('says only attention, not why, when no key is saved yet', () => {
    expect(backupStatusHealth(setup({}, null), null, null)).toEqual({
      status: 'attention',
    });
  });

  it('says ok after a recent backup, and attention once it is overdue', () => {
    const recent = backupStatusHealth(
      setup({}),
      jobsWith(new Date(NOW - 60_000).toISOString()),
      null,
      NOW,
    );
    expect(recent).toMatchObject({
      status: 'ok',
      stale: false,
      failing: false,
    });
    // Where the backups are is the owner's to see, not this route's.
    expect(Object.keys(recent ?? {}).sort()).toEqual(
      ['failing', 'lastFailureAt', 'lastSuccessAt', 'stale', 'status'].sort(),
    );
    expect(
      backupStatusHealth(
        setup({}),
        jobsWith(new Date(NOW - 3 * 86_400_000).toISOString()),
        null,
        NOW,
      ),
    ).toMatchObject({ status: 'attention', stale: true });
  });

  it('says attention when backups could not all go off-site', () => {
    const report = createOffsiteReport();
    report.skipped = [
      { name: 'big-money-fixture.tar.gz.age', code: 'backup.offsite-400' },
    ];
    expect(
      backupStatusHealth(
        setup({}),
        jobsWith(new Date(NOW - 60_000).toISOString()),
        report,
        NOW,
      ),
    ).toMatchObject({ status: 'attention', offsite: { skipped: 1 } });
  });
});
