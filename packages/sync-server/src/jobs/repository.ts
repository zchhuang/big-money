// Scoped SQL and the atomic primitives the job service and worker build on.
// Every state change that two workers could race on runs in an IMMEDIATE
// transaction, which takes SQLite's write lock before reading, so a second
// process or connection waits instead of reading a row the first is changing.
//
// Only type imports here: the cross-process test loads this file directly.
import type Database from 'better-sqlite3';

import type {
  JobErrorInfo,
  JobOwnerKind,
  JobState,
  RunOutcome,
} from './models';

export type JobRow = {
  id: string;
  type: string;
  owner_kind: JobOwnerKind;
  owner_id: string;
  job_key: string;
  payload: string;
  state: JobState;
  attempts: number;
  max_attempts: number;
  run_at: number;
  lease_owner: string | null;
  /** The run that holds the lease; heartbeat and finish are fenced on it. */
  run_id: number | null;
  lease_expires_at: number | null;
  cancel_requested: number;
  rerun_requested: number;
  error_code: string | null;
  error_action: string | null;
  error_message: string | null;
  created_at: number;
  updated_at: number;
  finished_at: number | null;
};

export type ScheduleRow = {
  owner_kind: JobOwnerKind;
  owner_id: string;
  id: string;
  type: string;
  job_key: string;
  payload: string;
  every_ms: number | null;
  cron: string | null;
  timezone: string | null;
  next_run_at: number;
};

export type OwnerRef = { kind: JobOwnerKind; id: string };

export type NewJob = {
  id: string;
  type: string;
  owner: OwnerRef;
  key: string;
  payload: string;
  maxAttempts: number;
  runAt: number;
  rerunIfRunning: boolean;
};

/** What a finished attempt leaves the job as. */
export type Completion =
  | { outcome: 'succeeded' }
  | { outcome: 'cancelled' }
  | { outcome: 'interrupted' }
  | {
      outcome: 'error' | 'timed_out';
      state: 'queued' | 'failed' | 'dead';
      runAt: number;
      error: JobErrorInfo;
    };

const LIVE = "('queued', 'running')";
const TERMINAL = "('succeeded', 'failed', 'dead', 'cancelled')";
const OVERDUE_MS = 5 * 60_000;
const RECENT_MS = 24 * 60 * 60_000;
/** How long a schedule this version cannot evaluate waits before a retry. */
const BROKEN_SCHEDULE_RETRY_MS = 60 * 60_000;

export function createJobRepository(db: Database.Database) {
  function immediate<T>(fn: () => T): T {
    return db.transaction(fn).immediate();
  }

  function live(type: string, owner: OwnerRef, key: string) {
    return db
      .prepare(
        `SELECT * FROM jobs WHERE type = ? AND owner_kind = ? AND owner_id = ?
           AND job_key = ? AND state IN ${LIVE}`,
      )
      .get(type, owner.kind, owner.id, key) as JobRow | undefined;
  }

  function insertOrJoinUnlocked(job: NewJob, now: number) {
    const existing = live(job.type, job.owner, job.key);
    if (existing) {
      if (existing.state === 'queued' && job.runAt < existing.run_at) {
        db.prepare(
          'UPDATE jobs SET run_at = ?, updated_at = ? WHERE id = ?',
        ).run(job.runAt, now, existing.id);
      }
      // A run whose cancel was requested is ending: the new request must
      // still get a run, so it runs again after the cancel lands.
      if (
        existing.state === 'running' &&
        (job.rerunIfRunning || existing.cancel_requested)
      ) {
        db.prepare(
          'UPDATE jobs SET rerun_requested = 1, updated_at = ? WHERE id = ?',
        ).run(now, existing.id);
      }
      return { jobId: existing.id, joined: true };
    }
    db.prepare(
      `INSERT INTO jobs (id, type, owner_kind, owner_id, job_key, payload, state,
         max_attempts, run_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?)`,
    ).run(
      job.id,
      job.type,
      job.owner.kind,
      job.owner.id,
      job.key,
      job.payload,
      job.maxAttempts,
      job.runAt,
      now,
      now,
    );
    return { jobId: job.id, joined: false };
  }

  function closeRun(
    runId: number | null,
    now: number,
    outcome: RunOutcome,
    error: JobErrorInfo | null,
  ) {
    db.prepare(
      `UPDATE job_runs SET finished_at = ?, outcome = ?, error_code = ?,
         error_action = ?, error_message = ?
       WHERE id = ? AND finished_at IS NULL`,
    ).run(
      now,
      outcome,
      error?.code ?? null,
      error?.action ?? null,
      error?.message ?? null,
      runId,
    );
  }

  return {
    insertOrJoin(job: NewJob, now: number) {
      return immediate(() => insertOrJoinUnlocked(job, now));
    },

    /** Leases up to `limit` due jobs of the given types to one worker. */
    claimDue(input: {
      workerId: string;
      now: number;
      leaseMs: number;
      types: string[];
      limit: number;
    }): JobRow[] {
      if (input.types.length === 0 || input.limit <= 0) return [];
      return immediate(() => {
        const due = db
          .prepare(
            `SELECT id FROM jobs WHERE state = 'queued' AND run_at <= ?
               AND type IN (${input.types.map(() => '?').join(', ')})
             ORDER BY run_at, created_at LIMIT ?`,
          )
          .pluck()
          .all(input.now, ...input.types, input.limit) as string[];
        const claimed: JobRow[] = [];
        for (const id of due) {
          const row = db
            .prepare(
              `UPDATE jobs SET state = 'running', attempts = attempts + 1,
                 lease_owner = ?, lease_expires_at = ?, updated_at = ?
               WHERE id = ? AND state = 'queued' RETURNING *`,
            )
            .get(input.workerId, input.now + input.leaseMs, input.now, id) as
            | JobRow
            | undefined;
          if (!row) continue;
          const run = db
            .prepare(
              `INSERT INTO job_runs (job_id, attempt, worker_id, started_at)
               VALUES (?, ?, ?, ?)`,
            )
            .run(row.id, row.attempts, input.workerId, input.now);
          const runId = Number(run.lastInsertRowid);
          db.prepare('UPDATE jobs SET run_id = ? WHERE id = ?').run(
            runId,
            row.id,
          );
          claimed.push({ ...row, run_id: runId });
        }
        return claimed;
      });
    },

    /**
     * Extends the lease of a run that still holds it; reports a cancel
     * request. Fenced on the run, so a stale run of a reclaimed job fails.
     */
    heartbeat(jobId: string, runId: number, now: number, leaseMs: number) {
      const row = db
        .prepare(
          `UPDATE jobs SET lease_expires_at = ?
           WHERE id = ? AND run_id = ? AND state = 'running'
           RETURNING cancel_requested`,
        )
        .get(now + leaseMs, jobId, runId) as
        | { cancel_requested: number }
        | undefined;
      return {
        held: row !== undefined,
        cancelRequested: row?.cancel_requested === 1,
      };
    },

    /**
     * Records an attempt's result, only if this run still holds the lease.
     * Returns false when the job was recovered or taken over since.
     */
    finish(jobId: string, runId: number, now: number, completion: Completion) {
      return immediate(() => {
        const row = db
          .prepare(
            `SELECT * FROM jobs WHERE id = ? AND state = 'running' AND run_id = ?`,
          )
          .get(jobId, runId) as JobRow | undefined;
        if (!row) return false;
        // A cancel requested during the run wins over anything but success.
        if (row.cancel_requested && completion.outcome !== 'succeeded') {
          completion = { outcome: 'cancelled' };
        }
        // A rerun asked for during the run (rerunIfRunning, or an enqueue
        // after a cancel) starts fresh once this run succeeds or is cancelled.
        if (
          row.rerun_requested &&
          (completion.outcome === 'succeeded' ||
            completion.outcome === 'cancelled')
        ) {
          db.prepare(
            `UPDATE jobs SET state = 'queued', attempts = 0, run_at = ?,
               rerun_requested = 0, cancel_requested = 0, error_code = NULL,
               error_action = NULL, error_message = NULL
             WHERE id = ?`,
          ).run(now, jobId);
          closeRun(runId, now, completion.outcome, null);
        } else if (completion.outcome === 'succeeded') {
          db.prepare(
            `UPDATE jobs SET state = 'succeeded', finished_at = ?,
               error_code = NULL, error_action = NULL, error_message = NULL
             WHERE id = ?`,
          ).run(now, jobId);
          closeRun(runId, now, 'succeeded', null);
        } else if (completion.outcome === 'cancelled') {
          db.prepare(
            `UPDATE jobs SET state = 'cancelled', finished_at = ?
             WHERE id = ?`,
          ).run(now, jobId);
          closeRun(runId, now, 'cancelled', null);
        } else if (completion.outcome === 'interrupted') {
          // Shutdown is not the job's fault: hand it back unspent.
          db.prepare(
            `UPDATE jobs SET state = 'queued', attempts = MAX(attempts - 1, 0),
               run_at = ?
             WHERE id = ?`,
          ).run(now, jobId);
          closeRun(runId, now, 'interrupted', null);
        } else {
          const { error } = completion;
          db.prepare(
            `UPDATE jobs SET state = ?, run_at = ?, finished_at = ?,
               error_code = ?, error_action = ?, error_message = ?
             WHERE id = ?`,
          ).run(
            completion.state,
            completion.runAt,
            completion.state === 'queued' ? null : now,
            error.code,
            error.action,
            error.message,
            jobId,
          );
          closeRun(runId, now, completion.outcome, error);
        }
        db.prepare(
          `UPDATE jobs SET lease_owner = NULL, lease_expires_at = NULL,
             run_id = NULL, updated_at = ? WHERE id = ?`,
        ).run(now, jobId);
        return true;
      });
    },

    /**
     * Hands back jobs whose worker stopped renewing its lease (a crash, a
     * killed process). The attempt counts, so a job that keeps crashing its
     * worker still reaches its cap.
     */
    recoverExpired(now: number) {
      return immediate(() => {
        const expired = db
          .prepare(
            `SELECT * FROM jobs WHERE state = 'running' AND lease_expires_at < ?`,
          )
          .all(now) as JobRow[];
        const error: JobErrorInfo = {
          code: 'WORKER_LOST',
          action: null,
          message: 'The worker running this job stopped.',
        };
        for (const row of expired) {
          // Cancelled, unless it was enqueued again after the cancel: then
          // it starts fresh, as `finish` does.
          const fresh = row.cancel_requested === 1 && row.rerun_requested === 1;
          const state = fresh
            ? 'queued'
            : row.cancel_requested
              ? 'cancelled'
              : row.attempts >= row.max_attempts
                ? 'dead'
                : 'queued';
          // A requeued job runs again anyway, so a pending rerun is spent.
          // A cancelled or fresh one records nothing about the lost worker.
          const stored = state === 'cancelled' || fresh ? null : error;
          db.prepare(
            `UPDATE jobs SET state = ?, attempts = ?, run_at = ?, finished_at = ?,
               lease_owner = NULL, lease_expires_at = NULL, run_id = NULL,
               cancel_requested = ?, rerun_requested = 0, updated_at = ?,
               error_code = ?, error_action = NULL, error_message = ?
             WHERE id = ?`,
          ).run(
            state,
            fresh ? 0 : row.attempts,
            now,
            state === 'queued' ? null : now,
            fresh ? 0 : row.cancel_requested,
            now,
            stored?.code ?? null,
            stored?.message ?? null,
            row.id,
          );
          closeRun(row.run_id, now, 'lost', error);
        }
        return expired.length;
      });
    },

    cancel(jobId: string, owner: OwnerRef, now: number) {
      return immediate(() => {
        const queued = db
          .prepare(
            `UPDATE jobs SET state = 'cancelled', finished_at = ?, updated_at = ?
             WHERE id = ? AND owner_kind = ? AND owner_id = ? AND state = 'queued'`,
          )
          .run(now, now, jobId, owner.kind, owner.id);
        if (queued.changes > 0) return true;
        const running = db
          .prepare(
            `UPDATE jobs SET cancel_requested = 1, rerun_requested = 0, updated_at = ?
             WHERE id = ? AND owner_kind = ? AND owner_id = ? AND state = 'running'`,
          )
          .run(now, jobId, owner.kind, owner.id);
        return running.changes > 0;
      });
    },

    cancelOwner(owner: OwnerRef, now: number) {
      immediate(() => {
        db.prepare(
          `UPDATE jobs SET state = 'cancelled', finished_at = ?, updated_at = ?
           WHERE owner_kind = ? AND owner_id = ? AND state = 'queued'`,
        ).run(now, now, owner.kind, owner.id);
        db.prepare(
          `UPDATE jobs SET cancel_requested = 1, rerun_requested = 0, updated_at = ?
           WHERE owner_kind = ? AND owner_id = ? AND state = 'running'`,
        ).run(now, owner.kind, owner.id);
        db.prepare(
          'DELETE FROM job_schedules WHERE owner_kind = ? AND owner_id = ?',
        ).run(owner.kind, owner.id);
      });
    },

    /**
     * Creates a schedule at `next_run_at`, or updates one. An update keeps
     * the stored next run (so `firstRunAt` applies only on create) and can
     * only bring it earlier, to `nextRunOnUpdate`.
     */
    upsertSchedule(
      schedule: ScheduleRow,
      nextRunOnUpdate: number,
      now: number,
    ) {
      db.prepare(
        `INSERT INTO job_schedules (owner_kind, owner_id, id, type, job_key,
           payload, every_ms, cron, timezone, next_run_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (owner_kind, owner_id, id) DO UPDATE SET
           type = excluded.type, job_key = excluded.job_key,
           payload = excluded.payload, every_ms = excluded.every_ms,
           cron = excluded.cron, timezone = excluded.timezone,
           next_run_at = MIN(next_run_at, ?),
           updated_at = excluded.updated_at`,
      ).run(
        schedule.owner_kind,
        schedule.owner_id,
        schedule.id,
        schedule.type,
        schedule.job_key,
        schedule.payload,
        schedule.every_ms,
        schedule.cron,
        schedule.timezone,
        schedule.next_run_at,
        now,
        now,
        nextRunOnUpdate,
      );
    },

    listSchedules(type: string) {
      return db
        .prepare('SELECT * FROM job_schedules WHERE type = ? ORDER BY id')
        .all(type) as ScheduleRow[];
    },

    deleteSchedule(id: string, owner: OwnerRef) {
      return (
        db
          .prepare(
            'DELETE FROM job_schedules WHERE owner_kind = ? AND owner_id = ? AND id = ?',
          )
          .run(owner.kind, owner.id, id).changes > 0
      );
    },

    /**
     * Queues one job for each schedule that is due (unless `build` returns
     * null), and moves the schedule to the run `next` gives. A schedule with
     * no next run is removed. Each schedule runs in its own savepoint: one
     * that throws is rolled back and retried an hour later, and the others
     * still run.
     */
    enqueueDueSchedules(
      now: number,
      build: (schedule: ScheduleRow) => NewJob | null,
      next: (schedule: ScheduleRow) => number | null,
      onScheduleError: (schedule: ScheduleRow, error: unknown) => void,
    ) {
      return immediate(() => {
        const due = db
          .prepare('SELECT * FROM job_schedules WHERE next_run_at <= ?')
          .all(now) as ScheduleRow[];
        const where = 'WHERE owner_kind = ? AND owner_id = ? AND id = ?';
        const moveTo = db.prepare(
          `UPDATE job_schedules SET next_run_at = ?, updated_at = ? ${where}`,
        );
        let failed = 0;
        for (const schedule of due) {
          const ids = [schedule.owner_kind, schedule.owner_id, schedule.id];
          try {
            // Nested: a savepoint, so a throw undoes only this schedule.
            db.transaction(() => {
              const job = build(schedule);
              if (job) insertOrJoinUnlocked(job, now);
              const nextRunAt = next(schedule);
              if (nextRunAt === null) {
                db.prepare(`DELETE FROM job_schedules ${where}`).run(...ids);
              } else {
                moveTo.run(nextRunAt, now, ...ids);
              }
            })();
          } catch (error) {
            failed++;
            moveTo.run(now + BROKEN_SCHEDULE_RETRY_MS, now, ...ids);
            onScheduleError(schedule, error);
          }
        }
        return { due: due.length, failed };
      });
    },

    getJob(jobId: string, owner: OwnerRef) {
      return db
        .prepare(
          'SELECT * FROM jobs WHERE id = ? AND owner_kind = ? AND owner_id = ?',
        )
        .get(jobId, owner.kind, owner.id) as JobRow | undefined;
    },

    listJobs(
      owner: OwnerRef,
      filter: { type?: string; key?: string; limit: number },
    ) {
      return db
        .prepare(
          `SELECT * FROM jobs WHERE owner_kind = ? AND owner_id = ?
             AND (? IS NULL OR type = ?) AND (? IS NULL OR job_key = ?)
           ORDER BY created_at DESC, rowid DESC LIMIT ?`,
        )
        .all(
          owner.kind,
          owner.id,
          filter.type ?? null,
          filter.type ?? null,
          filter.key ?? null,
          filter.key ?? null,
          filter.limit,
        ) as JobRow[];
    },

    /** The latest job, last success and failure, and the next run for a key. */
    keyStatus(owner: OwnerRef, type: string, key: string) {
      const params = [owner.kind, owner.id, type, key];
      const scope =
        'owner_kind = ? AND owner_id = ? AND type = ? AND job_key = ?';
      const joined =
        'j.owner_kind = ? AND j.owner_id = ? AND j.type = ? AND j.job_key = ?';
      const latest = db
        .prepare(
          `SELECT * FROM jobs WHERE ${scope} ORDER BY created_at DESC, rowid DESC LIMIT 1`,
        )
        .get(...params) as JobRow | undefined;
      const lastSuccessAt = db
        .prepare(
          `SELECT MAX(r.finished_at) FROM job_runs r JOIN jobs j ON j.id = r.job_id
           WHERE ${joined} AND r.outcome = 'succeeded'`,
        )
        .pluck()
        .get(...params) as number | null;
      const lastFailureAt = db
        .prepare(
          `SELECT MAX(r.finished_at) FROM job_runs r JOIN jobs j ON j.id = r.job_id
           WHERE ${joined}
             AND r.outcome IN ('error', 'timed_out', 'lost')`,
        )
        .pluck()
        .get(...params) as number | null;
      const nextScheduled = db
        .prepare(
          `SELECT MIN(next_run_at) FROM job_schedules
           WHERE ${scope}`,
        )
        .pluck()
        .get(...params) as number | null;
      return { latest, lastSuccessAt, lastFailureAt, nextScheduled };
    },

    healthCounts(now: number) {
      return db
        .prepare(
          `SELECT
             COUNT(*) FILTER (WHERE state = 'queued') AS queued,
             COUNT(*) FILTER (WHERE state = 'running') AS running,
             COUNT(*) FILTER (WHERE
               (state = 'queued' AND run_at < ?) OR
               (state = 'running' AND lease_expires_at < ?)) AS overdue,
             COUNT(*) FILTER (WHERE state = 'dead' AND finished_at >= ?) AS dead,
             COUNT(*) FILTER (WHERE state = 'failed' AND finished_at >= ?) AS failed
           FROM jobs WHERE state IN ${LIVE} OR (state IN ${TERMINAL} AND finished_at >= ?)`,
        )
        .get(
          now - OVERDUE_MS,
          now,
          now - RECENT_MS,
          now - RECENT_MS,
          now - RECENT_MS,
        ) as {
        queued: number;
        running: number;
        overdue: number;
        dead: number;
        failed: number;
      };
    },
  };
}

export type JobRepository = ReturnType<typeof createJobRepository>;
