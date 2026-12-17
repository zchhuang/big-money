// Validation, owner scoping and read models over the job repository. Safe to
// use from any process: it never runs handlers.
import { randomUUID } from 'node:crypto';

import createDebug from 'debug';

import type { FieldsOf } from '#logging/events';
import { log } from '#logging/logger';

import type {
  EnqueueInput,
  EnqueueResult,
  JobDefinition,
  JobOwner,
  JobOwnerKind,
  JobStatus,
  JobView,
  OwnerCheck,
  ScheduleInput,
  WaitResult,
} from './models';
import type {
  JobRepository,
  JobRow,
  OwnerRef,
  ScheduleRow,
} from './repository';
import { nextRunAfter, parseTiming } from './timing';
import type { ScheduleTiming } from './timing';

const debugSensitive = createDebug('actual-sensitive:jobs');

export type OwnerChecks = Partial<
  Record<Exclude<JobOwnerKind, 'system'>, OwnerCheck>
>;

export const DEFAULTS = {
  timeoutMs: 5 * 60_000,
  maxAttempts: 5,
  backoff: { baseMs: 30_000, maxMs: 60 * 60_000 },
};
const PAYLOAD_LIMIT = 4_096;
const TEXT = /^[\w.:@/-]{1,200}$/;
const TERMINAL = new Set(['succeeded', 'failed', 'dead', 'cancelled']);
// The largest time a JavaScript Date can hold.
const MAX_TIME = 8.64e15;

// oxlint-disable-next-line typescript/no-explicit-any
export type AnyJobDefinition = JobDefinition<any>;

export function ownerRef(owner: JobOwner): OwnerRef {
  if (owner.kind === 'system') return { kind: 'system', id: '' };
  if (
    (owner.kind === 'profile' ||
      owner.kind === 'file' ||
      owner.kind === 'user') &&
    typeof owner.id === 'string' &&
    TEXT.test(owner.id)
  ) {
    return { kind: owner.kind, id: owner.id };
  }
  throw new Error('Invalid job owner');
}

export function ownerOf(
  row: Pick<JobRow, 'owner_kind' | 'owner_id'>,
): JobOwner {
  return row.owner_kind === 'system'
    ? { kind: 'system' }
    : { kind: row.owner_kind, id: row.owner_id };
}

function timingOf(schedule: ScheduleRow): ScheduleTiming {
  return schedule.every_ms !== null
    ? { everyMs: schedule.every_ms, cron: null, timezone: null }
    : { everyMs: null, cron: schedule.cron ?? '', timezone: schedule.timezone };
}

/** A caller's epoch-millisecond time, or `fallback` when it gave none. */
function checkTime(name: string, value: number | undefined, fallback: number) {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_TIME) {
    throw new Error(`Invalid ${name}: use epoch milliseconds`);
  }
  return value;
}

function iso(ms: number | null) {
  return ms == null ? null : new Date(ms).toISOString();
}

function errorOf(row: JobRow) {
  return row.error_code
    ? {
        code: row.error_code,
        action: row.error_action,
        message: row.error_message,
      }
    : null;
}

export function toView(row: JobRow): JobView {
  return {
    id: row.id,
    type: row.type,
    key: row.job_key,
    state: row.state,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    runAt: new Date(row.run_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    finishedAt: iso(row.finished_at),
    lastError: errorOf(row),
  };
}

export function createJobService(deps: {
  repository: JobRepository;
  definitions: Map<string, AnyJobDefinition>;
  ownerChecks: OwnerChecks;
  now: () => number;
  pollMs: number;
}) {
  const { repository, definitions, ownerChecks, now } = deps;

  /**
   * Whether jobs may run for an owner now. `unknown` means the check threw
   * (a busy database): treat it as inactive for now, but try again later.
   */
  function ownerState(
    kind: JobOwnerKind,
    id: string,
  ): 'active' | 'inactive' | 'unknown' {
    const check = kind === 'system' ? undefined : ownerChecks[kind];
    if (!check) return 'active';
    try {
      return check(id) ? 'active' : 'inactive';
    } catch (error) {
      debugSensitive('Job owner check failed: %O', error);
      return 'unknown';
    }
  }

  function definitionOf(type: string) {
    const definition = definitions.get(type);
    if (!definition) throw new Error(`Unknown job type: ${type}`);
    return definition;
  }

  // Parses before storing, so a bad payload fails the caller, not a worker.
  function serialize(definition: AnyJobDefinition, payload: unknown) {
    definition.parsePayload(payload);
    const text = JSON.stringify(payload);
    if (text === undefined || text.length > PAYLOAD_LIMIT) {
      throw new Error('Job payload is too large');
    }
    return text;
  }

  function checkKey(key: string) {
    if (!TEXT.test(key)) throw new Error('Invalid job key');
    return key;
  }

  function getJob(jobId: string, owner: JobOwner) {
    const row = repository.getJob(jobId, ownerRef(owner));
    return row ? toView(row) : null;
  }

  return {
    enqueue: (type: string, input: EnqueueInput): EnqueueResult => {
      const definition = definitionOf(type);
      const id = randomUUID();
      const result = repository.insertOrJoin(
        {
          id,
          type,
          owner: ownerRef(input.owner),
          key: input.key === undefined ? id : checkKey(input.key),
          payload: serialize(definition, input.payload),
          maxAttempts: definition.maxAttempts ?? DEFAULTS.maxAttempts,
          runAt: checkTime('runAt', input.runAt, now()),
          rerunIfRunning: input.rerunIfRunning ?? false,
        },
        now(),
      );
      log.info('job.queued', {
        type: type as FieldsOf<'job.queued'>['type'],
        queued: result.jobId.slice(0, 8),
        joined: result.joined,
      });
      return result;
    },

    cancel: (jobId: string, owner: JobOwner) => {
      return repository.cancel(jobId, ownerRef(owner), now());
    },

    cancelOwner: (owner: JobOwner) => {
      repository.cancelOwner(ownerRef(owner), now());
    },

    schedule: (input: ScheduleInput) => {
      const definition = definitionOf(input.type);
      const timing = parseTiming(input);
      const owner = ownerRef(input.owner);
      const at = now();
      const upcoming = nextRunAfter(timing, at, null) ?? at;
      repository.upsertSchedule(
        {
          owner_kind: owner.kind,
          owner_id: owner.id,
          id: checkKey(input.id),
          type: input.type,
          job_key: checkKey(input.key ?? `schedule:${input.id}`),
          payload: serialize(definition, input.payload),
          every_ms: timing.everyMs,
          cron: timing.cron,
          timezone: timing.timezone,
          // Applies only when the schedule is created; an update keeps its
          // next run, or brings it earlier.
          next_run_at: checkTime(
            'firstRunAt',
            input.firstRunAt,
            timing.everyMs !== null ? at : upcoming,
          ),
        },
        upcoming,
        at,
      );
    },

    unschedule: (id: string, owner: JobOwner) => {
      return repository.deleteSchedule(id, ownerRef(owner));
    },

    /**
     * Every schedule of a job type, across owners: for a module reconciling
     * its schedules with what it stores (system code, never a request path).
     */
    listSchedules: (type: string) => {
      return repository.listSchedules(type).map(row => ({
        id: row.id,
        owner: ownerOf(row),
        key: row.job_key,
      }));
    },

    /** Queues due schedules; called by the worker on each tick. */
    enqueueDueSchedules: () => {
      return repository.enqueueDueSchedules(
        now(),
        // An owner that is gone or disabled gets no jobs; its schedule keeps
        // its rhythm and resumes if the owner comes back. When the check
        // throws, the job is queued anyway: the worker checks again before
        // running it and retries, so a busy moment does not cost a whole run.
        schedule =>
          ownerState(schedule.owner_kind, schedule.owner_id) === 'inactive'
            ? null
            : {
                id: randomUUID(),
                type: schedule.type,
                owner: { kind: schedule.owner_kind, id: schedule.owner_id },
                key: schedule.job_key,
                payload: schedule.payload,
                maxAttempts:
                  definitions.get(schedule.type)?.maxAttempts ??
                  DEFAULTS.maxAttempts,
                runAt: now(),
                rerunIfRunning: false,
              },
        schedule =>
          nextRunAfter(timingOf(schedule), now(), schedule.next_run_at),
        (schedule, error) => {
          debugSensitive(
            'Schedule %s could not be queued: %O',
            schedule.id,
            error,
          );
          // The id is chosen by the caller, so it goes only to the debug
          // channel above.
          console.warn(
            `A ${schedule.type} schedule (owner kind ${schedule.owner_kind}) could not be queued; retrying in an hour`,
          );
        },
      );
    },

    ownerState,

    getJob,

    listJobs: (
      owner: JobOwner,
      filter: { type?: string; key?: string; limit?: number } = {},
    ) => {
      return repository
        .listJobs(ownerRef(owner), {
          type: filter.type,
          key: filter.key,
          limit: Math.min(Math.max(filter.limit ?? 50, 1), 500),
        })
        .map(toView);
    },

    status: (owner: JobOwner, type: string, key: string): JobStatus => {
      const { latest, lastSuccessAt, lastFailureAt, nextScheduled } =
        repository.keyStatus(ownerRef(owner), type, key);
      const queuedAt = latest?.state === 'queued' ? latest.run_at : null;
      const next =
        queuedAt == null
          ? nextScheduled
          : nextScheduled == null
            ? queuedAt
            : Math.min(queuedAt, nextScheduled);
      return {
        state: latest?.state ?? null,
        lastSuccessAt: iso(lastSuccessAt),
        lastFailureAt: iso(lastFailureAt),
        lastError: latest ? errorOf(latest) : null,
        nextRunAt: iso(next),
      };
    },

    /**
     * Resolves when the job finishes, or after `timeoutMs` with `timedOut`.
     * Giving up does not stop the job. Polls, so it works across processes.
     */
    waitFor: async (
      jobId: string,
      owner: JobOwner,
      options: { timeoutMs: number; signal?: AbortSignal },
    ): Promise<WaitResult> => {
      const deadline = now() + options.timeoutMs;
      for (;;) {
        const job = getJob(jobId, owner);
        if (!job || TERMINAL.has(job.state)) return { timedOut: false, job };
        const left = deadline - now();
        if (left <= 0 || options.signal?.aborted) {
          return { timedOut: true, job };
        }
        await new Promise<void>(resolve => {
          const timer = setTimeout(done, Math.min(deps.pollMs, left));
          options.signal?.addEventListener('abort', done, { once: true });
          function done() {
            clearTimeout(timer);
            options.signal?.removeEventListener('abort', done);
            resolve();
          }
        });
      }
    },
  };
}

export type JobService = ReturnType<typeof createJobService>;
