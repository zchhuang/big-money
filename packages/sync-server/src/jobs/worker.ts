// Claims due jobs and runs their handlers: leases with heartbeats, timeouts,
// cancellation, retries with backoff, and a clean stop.
import createDebug from 'debug';

import type { FieldsOf } from '#logging/events';
import { log, withLogContext } from '#logging/logger';

import { PermanentJobError, RetryableJobError, toErrorInfo } from './errors';
import type { JobErrorInfo } from './models';
import type { Completion, JobRepository, JobRow } from './repository';
import type { AnyJobDefinition, JobService } from './service';
import { DEFAULTS, ownerOf } from './service';

const debugSensitive = createDebug('actual-sensitive:jobs');

/** The longest delay a handler's `retryAfterMs` can ask for: a week. */
const MAX_RETRY_AFTER_MS = 7 * 24 * 60 * 60_000;

type AbortKind = 'timeout' | 'cancel' | 'lost' | 'shutdown';

class JobAborted extends Error {
  constructor(readonly kind: AbortKind) {
    super(`Job aborted: ${kind}`);
    this.name = 'JobAborted';
  }
}

export type WorkerOptions = {
  workerId: string;
  now: () => number;
  pollMs: number;
  leaseMs: number;
  concurrency: number;
  random: () => number;
};

/** Exponential backoff with up to 50% jitter below the full delay. */
export function backoffDelay(
  attempt: number,
  backoff: { baseMs: number; maxMs: number },
  random: () => number,
) {
  const full = Math.min(
    backoff.maxMs,
    backoff.baseMs * 2 ** Math.max(attempt - 1, 0),
  );
  return Math.round(full * (0.5 + 0.5 * random()));
}

export function createJobWorker(deps: {
  repository: JobRepository;
  service: JobService;
  definitions: Map<string, AnyJobDefinition>;
  options: WorkerOptions;
}) {
  const { repository, service, definitions, options } = deps;
  const { now } = options;
  // Keyed by run, not job: a job recovered from a stale run of this worker
  // must not overwrite or drop that run's entry.
  const active = new Map<
    number,
    {
      controller: AbortController;
      done: Promise<void>;
      renew: () => void;
      stopTimers: () => void;
    }
  >();
  // Runs whose handler is still going after its timeout aborted it.
  const overrunning = new Set<number>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let closed = false;
  let lastTickAt: number | null = null;

  function abort(controller: AbortController, kind: AbortKind) {
    if (!controller.signal.aborted) controller.abort(new JobAborted(kind));
  }

  function decide(
    row: JobRow,
    definition: AnyJobDefinition,
    error: unknown,
    signal: AbortSignal,
  ): Completion | null {
    const reason = signal.aborted ? signal.reason : null;
    if (reason instanceof JobAborted) {
      if (reason.kind === 'lost') return null;
      if (reason.kind === 'shutdown') return { outcome: 'interrupted' };
      if (reason.kind === 'cancel') return { outcome: 'cancelled' };
    }
    const timedOut = reason instanceof JobAborted && reason.kind === 'timeout';
    const info: JobErrorInfo = timedOut
      ? {
          code: 'TIMED_OUT',
          action: null,
          message: 'The job took too long and was stopped.',
        }
      : toErrorInfo(error);
    const outcome = timedOut ? 'timed_out' : 'error';
    if (!timedOut && error instanceof PermanentJobError) {
      return { outcome, state: 'failed', runAt: now(), error: info };
    }
    // The cap stored with the job, so a changed definition does not disagree
    // with what recovery and the job's view use.
    if (row.attempts >= row.max_attempts) {
      return { outcome, state: 'dead', runAt: now(), error: info };
    }
    const delay =
      !timedOut &&
      error instanceof RetryableJobError &&
      error.retryAfterMs != null &&
      Number.isFinite(error.retryAfterMs)
        ? Math.min(Math.max(error.retryAfterMs, 0), MAX_RETRY_AFTER_MS)
        : backoffDelay(
            row.attempts,
            definition.backoff ?? DEFAULTS.backoff,
            options.random,
          );
    return { outcome, state: 'queued', runAt: now() + delay, error: info };
  }

  function execute(row: JobRow, runId: number, definition: AnyJobDefinition) {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      overrunning.add(runId);
      abort(controller, 'timeout');
    }, definition.timeoutMs ?? DEFAULTS.timeoutMs);
    let warned = false;
    function renew() {
      if (overrunning.has(runId) && !warned) {
        // The run keeps its lease and slot, so it is never run twice here,
        // but it stalls this worker: say so, and count it in health.
        warned = true;
        console.warn(
          `Job ${row.type} ${row.id} is still running past its timeout; it holds a worker slot until it stops`,
        );
      }
      try {
        const lease = repository.heartbeat(
          row.id,
          runId,
          now(),
          options.leaseMs,
        );
        if (!lease.held) abort(controller, 'lost');
        else if (lease.cancelRequested) abort(controller, 'cancel');
      } catch (error) {
        debugSensitive('Job heartbeat failed: %O', error);
      }
    }
    const heartbeat = setInterval(
      renew,
      Math.max(Math.floor(options.leaseMs / 3), 1),
    );
    function stopTimers() {
      clearTimeout(timeout);
      clearInterval(heartbeat);
    }

    async function run(): Promise<Completion | null> {
      // Fail closed: never run for an owner that is gone or disabled.
      const owner = service.ownerState(row.owner_kind, row.owner_id);
      if (owner === 'unknown') {
        return decide(
          row,
          definition,
          new RetryableJobError({
            code: 'OWNER_CHECK_FAILED',
            message: 'Could not confirm the owner of this job; will retry.',
          }),
          controller.signal,
        );
      }
      if (owner === 'inactive') {
        return {
          outcome: 'error',
          state: 'failed',
          runAt: now(),
          error: {
            code: 'OWNER_INACTIVE',
            action: null,
            message: 'The owner of this job no longer exists or is disabled.',
          },
        };
      }
      let payload: unknown;
      try {
        payload = definition.parsePayload(JSON.parse(row.payload));
      } catch {
        // Stored before a change to the job's payload: retrying cannot help.
        return {
          outcome: 'error',
          state: 'failed',
          runAt: now(),
          error: {
            code: 'INVALID_PAYLOAD',
            action: null,
            message: 'The job was queued with data this version cannot read.',
          },
        };
      }
      try {
        await definition.run({
          jobId: row.id,
          payload,
          owner: ownerOf(row),
          attempt: row.attempts,
          signal: controller.signal,
        });
        return { outcome: 'succeeded' };
      } catch (error) {
        if (
          !(
            error instanceof PermanentJobError ||
            error instanceof RetryableJobError ||
            error instanceof JobAborted
          )
        ) {
          debugSensitive('Job %s (%s) threw: %O', row.id, row.type, error);
        }
        return decide(row, definition, error, controller.signal);
      }
    }

    const type = row.type as FieldsOf<'job.end'>['type'];
    const start = performance.now();
    const ids = { job: row.id.slice(0, 8) };
    const done = withLogContext(ids, () => {
      log.info('job.start', { type, attempt: row.attempts });
      return run().then(finish);
    });

    function finish(completion: Completion | null) {
      logEnd(completion);
      stopTimers();
      active.delete(runId);
      overrunning.delete(runId);
      if (closed || completion === null) return;
      let recorded = false;
      try {
        recorded = repository.finish(row.id, runId, now(), completion);
      } catch (error) {
        // The lease will expire and another tick will recover the job.
        debugSensitive('Recording job %s failed: %O', row.id, error);
      }
      // Not while stopping: the process is going away, and what the hook
      // would queue is a follow-up a later schedule covers (JOBS.md).
      if (recorded && running && definition.afterOutcome) {
        const hookFailed = (error: unknown) => {
          console.warn(
            `Job ${row.type} ${row.id}: its after-outcome hook failed`,
          );
          debugSensitive('After-outcome hook for %s threw: %O', row.id, error);
        };
        try {
          // Typed as returning void, but an async function fits that type:
          // catch its rejection too, or it would go unhandled.
          const returned: unknown = definition.afterOutcome({
            jobId: row.id,
            owner: ownerOf(row),
            outcome: completion.outcome,
          });
          if (returned instanceof Promise) returned.catch(hookFailed);
        } catch (error) {
          hookFailed(error);
        }
      }
    }

    function logEnd(completion: Completion | null) {
      const failure =
        completion && 'error' in completion ? completion : undefined;
      const level = failure ? 'warn' : 'info';
      log[level]('job.end', {
        type,
        attempt: row.attempts,
        // No completion: another worker took the job over.
        outcome: completion?.outcome ?? 'lost',
        code: failure?.error.code,
        next: failure
          ? failure.state === 'queued'
            ? 'retry'
            : failure.state
          : null,
        retry_s:
          failure?.state === 'queued'
            ? Math.max(0, Math.round((failure.runAt - now()) / 1000))
            : null,
        ms: Math.round(performance.now() - start),
      });
    }
    active.set(runId, { controller, done, renew, stopTimers });
  }

  function tick() {
    timer = null;
    if (!running) return;
    lastTickAt = now();
    try {
      // Renew this worker's own leases first: after a stall (a laptop asleep)
      // they may have run out, and recovery would hand its jobs out again.
      for (const run of active.values()) run.renew();
      repository.recoverExpired(now());
      try {
        service.enqueueDueSchedules();
      } catch (error) {
        // Each broken schedule is set aside on its own; this catches the
        // scheduler's query failing (a busy database), which must not stop
        // queued jobs from running.
        debugSensitive('Queueing due schedules failed: %O', error);
        console.warn('Job schedules could not be queued; retrying next tick');
      }
      const claimed = repository.claimDue({
        workerId: options.workerId,
        now: now(),
        leaseMs: options.leaseMs,
        types: [...definitions.keys()],
        limit: options.concurrency - active.size,
      });
      for (const row of claimed) {
        const definition = definitions.get(row.type);
        if (definition && row.run_id !== null) {
          execute(row, row.run_id, definition);
        }
      }
    } catch (error) {
      debugSensitive('Job tick failed: %O', error);
      console.warn('Job scheduler tick failed; retrying on the next tick');
    }
    if (running) timer = setTimeout(tick, options.pollMs);
  }

  return {
    get running() {
      return running;
    },
    get lastTickAt() {
      return lastTickAt;
    },
    /** Handlers in this process still running after their timeout. */
    get overrunning() {
      return overrunning.size;
    },

    /** Starts polling. Does nothing when no job types are registered. */
    start() {
      if (running || closed || definitions.size === 0) return;
      running = true;
      tick();
    },

    /**
     * Stops claiming, aborts running handlers, and waits up to `graceMs` for
     * them to hand their jobs back. Handlers still running after that keep
     * their lease until it expires, and the next start recovers them.
     */
    async stop(graceMs: number) {
      running = false;
      if (timer) clearTimeout(timer);
      timer = null;
      const pending = [...active.values()];
      for (const run of pending) abort(run.controller, 'shutdown');
      if (graceMs > 0 && pending.length > 0) {
        let wait: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          Promise.all(pending.map(run => run.done)),
          new Promise<void>(resolve => (wait = setTimeout(resolve, graceMs))),
        ]);
        clearTimeout(wait);
      }
      for (const run of active.values()) run.stopTimers();
      closed = true;
    },
  };
}
