import { parseAlertPayload } from '#alerts/payloads';
import type { JobStatus } from '#jobs/models';

import { backupAttention } from './backup-attention';

const NOW = Date.parse('2026-12-12T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;

function status(overrides: Partial<JobStatus>): JobStatus {
  return {
    state: 'succeeded',
    lastSuccessAt: new Date(NOW - 9 * HOUR).toISOString(),
    lastFailureAt: null,
    lastError: null,
    nextRunAt: null,
    ...overrides,
  };
}

describe('the backup.attention source', () => {
  it('raises an action alert, with the job error code, when the last run failed for good', () => {
    for (const state of ['failed', 'dead'] as const) {
      const report = backupAttention(
        status({
          state,
          lastFailureAt: new Date(NOW - HOUR).toISOString(),
          lastError: {
            code: 'backup.ENOSPC',
            action: null,
            message: 'The backup could not be written (ENOSPC).',
          },
        }),
        NOW,
      );
      expect(report).toEqual({
        type: 'backup.attention',
        subjects: ['backup:server'],
        unknown: [],
        raised: [
          {
            type: 'backup.attention',
            dedupeKey: 'backup:server',
            severity: 'action',
            variant: 'action:failed',
            payload: {
              reason: 'failed',
              lastSuccessAt: new Date(NOW - 9 * HOUR).toISOString(),
              lastFailureAt: new Date(NOW - HOUR).toISOString(),
              code: 'space',
            },
          },
        ],
      });
    }
  });

  it('warns when no backup succeeded in 48 hours, or ever', () => {
    for (const lastSuccessAt of [
      new Date(NOW - 49 * HOUR).toISOString(),
      null,
    ]) {
      const report = backupAttention(status({ lastSuccessAt }), NOW);
      expect(report.raised).toEqual([
        expect.objectContaining({
          severity: 'warning',
          variant: 'warning:stale',
          payload: {
            reason: 'stale',
            lastSuccessAt,
            lastFailureAt: null,
            code: null,
          },
        }),
      ]);
    }
  });

  it('raises nothing for a backup within 48 hours, so an open alert resolves', () => {
    expect(
      backupAttention(
        status({ lastSuccessAt: new Date(NOW - 47 * HOUR).toISOString() }),
        NOW,
      ),
    ).toEqual({
      type: 'backup.attention',
      subjects: ['backup:server'],
      raised: [],
      unknown: [],
    });
  });

  it('does not judge while a run is queued or running, even a retry after a failure', () => {
    for (const state of ['queued', 'running'] as const) {
      const report = backupAttention(
        status({
          state,
          lastSuccessAt: null,
          lastFailureAt: new Date(NOW - HOUR).toISOString(),
        }),
        NOW,
      );
      expect(report.raised).toEqual([]);
      expect(report.unknown).toEqual(['backup:server']);
    }
  });

  it('raises the offsite problem when the off-site copy failed for good, and the backup is fine', () => {
    const offsite = status({
      state: 'dead',
      lastSuccessAt: null,
      lastFailureAt: new Date(NOW - HOUR).toISOString(),
      lastError: {
        code: 'backup.offsite-503',
        action: null,
        message: 'The off-site copy could not be uploaded.',
      },
    });
    const report = backupAttention(status({}), NOW, offsite);
    expect(report.raised).toEqual([
      expect.objectContaining({
        severity: 'action',
        payload: {
          reason: 'failed',
          lastSuccessAt: new Date(NOW - 9 * HOUR).toISOString(),
          lastFailureAt: new Date(NOW - HOUR).toISOString(),
          code: 'offsite',
        },
      }),
    ]);
    // A failed backup is the bigger problem, and says its own code.
    const both = backupAttention(
      status({
        state: 'failed',
        lastError: { code: 'backup.ENOSPC', action: null, message: null },
      }),
      NOW,
      offsite,
    );
    expect(both.raised[0].payload.code).toBe('space');
  });

  it('says how many backups could not be uploaded off-site, after a run that skipped them', () => {
    const report = backupAttention(status({}), NOW, status({}), 'on', 2);
    expect(report.raised).toEqual([
      expect.objectContaining({
        severity: 'action',
        variant: 'action:offsite-skipped',
        payload: {
          reason: 'failed',
          lastSuccessAt: new Date(NOW - 9 * HOUR).toISOString(),
          lastFailureAt: null,
          code: 'offsite-skipped',
          skipped: 2,
        },
      }),
    ]);
    // It survives being stored and read back.
    expect(
      parseAlertPayload('backup.attention', report.raised[0].payload),
    ).toEqual(report.raised[0].payload);
    expect(() =>
      parseAlertPayload('backup.attention', {
        ...report.raised[0].payload,
        skipped: 0,
      }),
    ).toThrow('alert-payload-invalid');
    // None skipped: nothing to say.
    expect(
      backupAttention(status({}), NOW, status({}), 'on', 0).raised,
    ).toEqual([]);
  });

  it('leaves the alert as it is until the first off-site run since start has counted', () => {
    const unknown = backupAttention(status({}), NOW, status({}), 'on', null);
    expect(unknown.unknown).toEqual(['backup:server']);
    expect(unknown.raised).toEqual([]);
    // A failed copy still says so.
    const failedCopy = backupAttention(
      status({}),
      NOW,
      status({
        state: 'dead',
        lastFailureAt: new Date(NOW).toISOString(),
        lastError: { code: 'backup.offsite-503', action: null, message: null },
      }),
      'on',
      null,
    );
    expect(failedCopy.raised[0]?.payload.code).toBe('offsite');
  });

  it('leaves the alert as it is while the off-site copy is still being tried', () => {
    const report = backupAttention(
      status({}),
      NOW,
      status({ state: 'queued', lastFailureAt: new Date(NOW).toISOString() }),
    );
    expect(report.unknown).toEqual(['backup:server']);
    expect(report.raised).toEqual([]);
    // Done: the alert resolves.
    expect(backupAttention(status({}), NOW, status({})).raised).toEqual([]);
  });

  it('asks the owner to save a key while backups are on without one', () => {
    const report = backupAttention(null, NOW, null, 'no-key');
    expect(report).toEqual({
      type: 'backup.attention',
      subjects: ['backup:server'],
      unknown: [],
      raised: [
        {
          type: 'backup.attention',
          dedupeKey: 'backup:server',
          severity: 'action',
          variant: 'action:no-key',
          payload: {
            reason: 'no-key',
            lastSuccessAt: null,
            lastFailureAt: null,
            code: null,
          },
        },
      ],
    });
    expect(
      parseAlertPayload('backup.attention', report.raised[0].payload),
    ).toEqual(report.raised[0].payload);
  });

  it('resolves, rather than deletes, an open alert when backups are turned off', () => {
    const failing = status({
      state: 'dead',
      lastError: { code: 'backup.ENOSPC', action: null, message: null },
    });
    expect(backupAttention(failing, NOW, null, 'off')).toEqual({
      type: 'backup.attention',
      subjects: ['backup:server'],
      raised: [],
      unknown: [],
    });
  });

  it('watches nothing when backups are off, so an old alert is deleted', () => {
    expect(backupAttention(null, NOW)).toEqual({
      type: 'backup.attention',
      subjects: [],
      raised: [],
      unknown: [],
    });
  });

  it('stores only a code from the closed set, never a raw job error', () => {
    const payload = {
      reason: 'failed',
      lastSuccessAt: null,
      lastFailureAt: new Date(NOW).toISOString(),
    };
    expect(
      parseAlertPayload('backup.attention', { ...payload, code: 'space' }),
    ).toEqual({ ...payload, code: 'space' });
    for (const code of ['backup.ENOSPC', '/srv/backups', 42]) {
      expect(() =>
        parseAlertPayload('backup.attention', { ...payload, code }),
      ).toThrow('alert-payload-invalid');
    }
  });
});
