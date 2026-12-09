import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';

import type Database from 'better-sqlite3';

import type { Jobs, JobsHealth } from './models';
import { createJobRepository } from './repository';
import { createJobService } from './service';
import type { AnyJobDefinition, OwnerChecks } from './service';
import { createJobWorker } from './worker';

export { PermanentJobError, RetryableJobError } from './errors';
export type * from './models';

const TYPE = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;

export type JobsOptions = {
  db: Database.Database;
  definitions: AnyJobDefinition[];
  /** Run-time owner checks by kind; a kind without one is not checked. */
  ownerChecks?: OwnerChecks;
  workerId?: string;
  pollMs?: number;
  leaseMs?: number;
  concurrency?: number;
  now?: () => number;
  random?: () => number;
};

/** Builds a job system over one SQLite connection. Nothing runs until start(). */
export function createJobs(options: JobsOptions): Jobs {
  const definitions = new Map<string, AnyJobDefinition>();
  for (const definition of options.definitions) {
    if (!TYPE.test(definition.type)) {
      throw new Error(`Invalid job type name: ${definition.type}`);
    }
    if (definitions.has(definition.type)) {
      throw new Error(`Job type registered twice: ${definition.type}`);
    }
    definitions.set(definition.type, definition);
  }
  const now = options.now ?? (() => Date.now());
  const pollMs = options.pollMs ?? 1_000;
  const leaseMs = options.leaseMs ?? 60_000;
  const repository = createJobRepository(options.db);
  const service = createJobService({
    repository,
    definitions,
    ownerChecks: options.ownerChecks ?? {},
    now,
    pollMs,
  });
  const worker = createJobWorker({
    repository,
    service,
    definitions,
    options: {
      workerId:
        options.workerId ?? `${hostname()}:${process.pid}:${randomUUID()}`,
      now,
      pollMs,
      leaseMs,
      concurrency: options.concurrency ?? 2,
      random: options.random ?? Math.random,
    },
  });

  function health(): JobsHealth {
    const counts = repository.healthCounts(now());
    return {
      enabled: definitions.size > 0,
      running: worker.running,
      types: [...definitions.keys()].sort(),
      queued: counts.queued,
      runningJobs: counts.running,
      overdue: counts.overdue,
      overrunning: worker.overrunning,
      dead: counts.dead,
      failed: counts.failed,
      lastTickAt:
        worker.lastTickAt == null
          ? null
          : new Date(worker.lastTickAt).toISOString(),
    };
  }

  return {
    enqueue: service.enqueue,
    cancel: service.cancel,
    cancelOwner: service.cancelOwner,
    schedule: service.schedule,
    unschedule: service.unschedule,
    listSchedules: service.listSchedules,
    getJob: service.getJob,
    listJobs: service.listJobs,
    status: service.status,
    waitFor: service.waitFor,
    health,
    start: () => worker.start(),
    stop: ({ graceMs = 10_000 } = {}) => worker.stop(graceMs),
  };
}
