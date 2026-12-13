// Alert evaluation as background jobs (docs/big-money/JOBS.md):
// `alerts.evaluate` runs every source for one profile; `alerts.sweep`, an
// hourly system schedule, purges alerts past the inbox window and queues an
// evaluation for each profile that has something to watch or open alerts,
// so conditions that arrive without an event (a connection going stale) are
// still noticed.
import type { JobDefinition, Jobs } from '#jobs/index';
import { PermanentJobError } from '#jobs/index';

import type { EventReport, SourceReport } from './models';
import { EVENT_OPEN_MS, EVENT_TYPES } from './models';
import type { AlertHousekeeping } from './repository';
import type { AlertService } from './service';
import { RESOLVED_KEPT_MS } from './service';

export const EVALUATE_JOB = 'alerts.evaluate';
export const SWEEP_JOB = 'alerts.sweep';
const EVALUATE_KEY = 'all';
const SWEEP_SCHEDULE = 'alerts.sweep';
export const SWEEP_EVERY_MS = 60 * 60_000;
/** A push of a deleted alert is kept this long: past the 24h stale cut. */
const DELIVERY_LOG_GONE_MS = 2 * 24 * 3_600_000;

/**
 * One profile's reports, one per alert type a source covers. `evaluatedAt`
 * is when this evaluation began, before anything was read.
 */
export type ReadReports = (
  profileId: string,
  signal: AbortSignal,
  evaluatedAt: number,
) => (SourceReport | EventReport)[] | Promise<(SourceReport | EventReport)[]>;

export type AlertJobDeps = {
  openAlerts: (profileId: string) => AlertService;
  readReports: ReadReports;
  /** Profiles with something to watch (a stored connection). */
  watchedProfiles: () => string[];
  housekeeping: AlertHousekeeping;
  resolveJobs: () => Jobs | null;
  /**
   * Pushes what an evaluation surfaced (W10 M3). A failure here is logged
   * and never undoes the evaluation: the inbox has every alert anyway.
   */
  fanOut?: (profileId: string, surfaced: string[]) => void;
  now?: () => number;
};

type EmptyPayload = Record<string, never>;
function parseEmpty(raw: unknown): EmptyPayload {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('invalid-alerts-payload');
  }
  return {};
}

/**
 * Queues an evaluation for a profile, or joins the one already queued
 * (pulling it earlier, never later). The caller must have authorized the
 * profile: it comes from a stored connection or the session.
 */
export function enqueueEvaluation(jobs: Jobs | null, profileId: string) {
  if (!jobs) return;
  jobs.enqueue(EVALUATE_JOB, {
    owner: { kind: 'profile', id: profileId },
    payload: {},
    key: EVALUATE_KEY,
    rerunIfRunning: true,
  });
}

export function evaluateJob(deps: AlertJobDeps): JobDefinition<EmptyPayload> {
  const now = deps.now ?? Date.now;
  return {
    type: EVALUATE_JOB,
    parsePayload: parseEmpty,
    timeoutMs: 60_000,
    maxAttempts: 3,
    async run({ owner, signal }) {
      if (owner.kind !== 'profile') {
        throw new PermanentJobError({
          code: 'OWNER_INVALID',
          action: 'configuration',
        });
      }
      // Taken before reading: a slower, older evaluation that finishes
      // later is then recognized and ignored.
      const evaluatedAt = now();
      const reports = await deps.readReports(owner.id, signal, evaluatedAt);
      signal.throwIfAborted();
      const alerts = deps.openAlerts(owner.id);
      const surfaced: string[] = [];
      for (const report of reports) {
        const result =
          'kind' in report
            ? alerts.applyEvents(report, evaluatedAt, now())
            : alerts.apply(report, evaluatedAt, now());
        surfaced.push(...result.surfaced);
      }
      if (deps.fanOut && surfaced.length > 0) {
        try {
          deps.fanOut(owner.id, surfaced);
        } catch (error) {
          console.warn('alert-delivery-fan-out-failed', {
            name: error instanceof Error ? error.name : 'unknown',
          });
        }
      }
    },
  };
}

export function sweepJob(deps: AlertJobDeps): JobDefinition<EmptyPayload> {
  const now = deps.now ?? Date.now;
  return {
    type: SWEEP_JOB,
    parsePayload: parseEmpty,
    timeoutMs: 60_000,
    maxAttempts: 3,
    async run({ owner }) {
      if (owner.kind !== 'system') {
        throw new PermanentJobError({
          code: 'OWNER_INVALID',
          action: 'configuration',
        });
      }
      // Alerts no one can see any more go: resolved past the inbox window.
      deps.housekeeping.purgeResolved(now() - RESOLVED_KEPT_MS);
      // Pushes of alerts that are gone, once past the delivery window.
      deps.housekeeping.purgeDeliveries(
        now() - DELIVERY_LOG_GONE_MS,
        now() - RESOLVED_KEPT_MS,
      );
      // An event stays in Needs you for a week at most.
      deps.housekeeping.expireEvents(EVENT_TYPES, now() - EVENT_OPEN_MS, now());
      // Otherwise it only queues each profile's own job, which runs under
      // that profile's owner check. A profile whose last connection went
      // still has open alerts to resolve or remove.
      const jobs = deps.resolveJobs();
      const profiles = new Set([
        ...deps.watchedProfiles(),
        ...deps.housekeeping.profilesWithOpenAlerts(),
      ]);
      for (const profileId of profiles) enqueueEvaluation(jobs, profileId);
    },
  };
}

/** Idempotent: scheduling again keeps one schedule and its next run. */
export function scheduleSweep(jobs: Jobs) {
  jobs.schedule({
    id: SWEEP_SCHEDULE,
    type: SWEEP_JOB,
    owner: { kind: 'system' },
    payload: {},
    everyMs: SWEEP_EVERY_MS,
  });
}
