# Background Jobs Contract

W8.1's job framework runs scheduled and on-demand work in the sync server,
with no browser open. It lives in `packages/sync-server/src/jobs/` and stores
everything in the server's `account.sqlite`. Any module can use it; the first
consumer is the connector refresh job (W1).

Decided 2026-12-08: an in-process scheduler on SQLite (architecture ledger
L007). A library with Redis or Postgres would add a second database to back up
and would not run in the desktop app. A separate worker process stays possible
later without a rewrite, because locking is done in the database.

## Guarantees

- **Survives restarts.** Jobs, runs, and schedules are rows. A job queued
  before a restart runs after it.
- **One worker per job.** A worker claims a job with an `UPDATE … WHERE
  state = 'queued'`, so of two workers (connections or processes) only one
  can move a job to `running`. The claim runs in an `IMMEDIATE` transaction,
  which takes the write lock before reading, so the second worker waits and
  then skips that job instead of failing on a lock upgrade. The lease belongs to that claim's run: renewing it and
  recording the result are fenced on the run id, so a stale run of a job that
  was recovered since is aborted (`lost`) and its result dropped. A worker
  renews its own leases every third of the lease length (60 s by default) and
  at the start of every tick, so a worker waking from a stall does not
  recover and rerun its own jobs.
- **One live job per key.** At most one `queued` or `running` job exists per
  type, owner, and key (a partial unique index). Enqueueing the same key again
  joins that job. After it finishes, the next enqueue makes a new job.
- **Crash recovery.** A job whose lease expires (the worker died) is handed
  back as a `lost` run and counts as an attempt. Handlers must therefore be
  idempotent: a worker that freezes past its lease (a laptop asleep) can
  overlap with the worker that recovered its job.
- **Retries.** A failed attempt is retried after
  `min(maxMs, baseMs × 2^(attempt−1))`, minus up to 50% jitter (defaults:
  30 s base, 1 h cap, 5 attempts). A handler can ask for a delay instead
  (`retryAfterMs`, capped at a week). At the attempt cap the job is `dead`.
- **Timeouts and cancellation.** Each type has a timeout (default 5 min).
  Timeout, cancellation, a lost lease, and shutdown abort `ctx.signal`. A
  timed-out attempt is retried. A handler that ignores the signal keeps its
  lease and its worker slot until it settles, so its job is never run twice
  in the same process. Such a run is logged once and counted as
  `overrunning` in health; enough of them stall the worker.
- **Clean shutdown.** `stop()` stops claiming, aborts running handlers, and
  waits up to 10 s. Jobs interrupted this way go back to `queued` without
  spending an attempt. A handler still running after that keeps its lease
  until it expires, and the next start recovers the job. On SIGTERM or
  SIGINT the server then raises the same signal again, so it still exits by
  that signal (status 143 or 130), as stock Actual does.
- **Off by default.** With no job type registered, no timer runs, nothing is
  claimed, and the server behaves as stock Actual. The tables still exist.

## States

| State       | Meaning                                                |
| ----------- | ------------------------------------------------------ |
| `queued`    | Waiting for `run_at`. Also a job between retries.      |
| `running`   | Leased to a worker.                                    |
| `succeeded` | Finished. Terminal.                                    |
| `failed`    | A `PermanentJobError`: retrying cannot help. Terminal. |
| `dead`      | A retryable failure at the attempt cap. Terminal.      |
| `cancelled` | Cancelled by its owner, or by `cancelOwner`. Terminal. |

Each attempt is a `job_runs` row with an outcome: `succeeded`, `error`,
`timed_out`, `cancelled`, `lost` (the lease expired), or `interrupted`
(shutdown).

## Defining a Job

```ts
import { PermanentJobError, RetryableJobError } from '#jobs/index';
import { registerJob } from '#jobs/runtime';

registerJob({
  type: 'connectors.refresh', // lowercase, dot-namespaced
  parsePayload: raw => parseRefreshPayload(raw), // throws on bad input
  timeoutMs: 120_000,
  maxAttempts: 5,
  async run({ payload, owner, attempt, signal }) {
    // Build stores from `owner`, never from the payload.
    // Check `signal` between pages; pass it to fetch.
    throw new PermanentJobError({
      code: 'ITEM_LOGIN_REQUIRED',
      action: 'reauthorize',
      message: 'Sign in to the bank again.',
    });
  },
});
```

A definition may add `afterOutcome({jobId, owner, outcome})`. The worker calls
it once an attempt's result is recorded, so whatever it queues sees that
result. It must be quick. A throw, or a rejection if it returns a promise, is
logged and ignored.

It runs **at most once** per attempt, outside the transaction that records
the result. It is skipped in these cases:

- the run lost its lease and its result was dropped;
- recording the result threw;
- the lease ran out and `recoverExpired` took the job back;
- the worker is stopping, including a run that ends inside the shutdown
  grace period;
- the process died between recording and the hook.

Use it for follow-ups that a schedule also covers, never for work that must
happen. `connectors.refresh` uses it to queue alert evaluation, and the
hourly alert sweep is the backstop ([ALERTS.md](ALERTS.md)).

Register at import time, before `app.ts` starts the server. A module that is
off (Plaid without `PLAID_ENABLED`) registers nothing.

Payloads are JSON up to 4 KB, stored in plain text. Put identifiers in them,
never tokens, credentials, or financial data. They are parsed at enqueue time,
so a bad payload fails the caller rather than a worker.

## Owners

Every job and schedule has an owner, fixed at enqueue time:
`{kind: 'profile', id}` (a W6 financial profile, which owns connections and
financial records), `{kind: 'file', id}` (a budget), `{kind: 'user', id}`, or
`{kind: 'system'}` for housekeeping that touches no one's data.

- Jobs that touch bank or financial data use the `profile` kind, never
  `file` or `user` (agreed with W6). `file` is for budget-file maintenance.
- **Run-time owner check.** `registerOwnerCheck(kind, check)` (from
  `#jobs/runtime`) sets one check per owner kind, run before every attempt
  and before a due schedule queues a job. W6 registers `profiles.isActive`
  for `profile`. When the check says no, the job fails as `OWNER_INACTIVE`
  without running or retrying, and the owner's schedules queue nothing (they
  keep their times and resume if the owner comes back). When the check
  throws (a busy database), the job does not run that attempt and is retried
  with backoff as `OWNER_CHECK_FAILED`; a due schedule still queues its job,
  which then retries the same way. Keep the check fast and synchronous: it
  runs inside the scheduler's write transaction, once per due schedule.
  Handlers need not repeat the check.
- The caller authorizes the owner before enqueueing; the framework does not
  check membership.
- The handler receives `ctx.owner` and must scope every store to it. It must
  not trust an owner or scope found in the payload.
- Every read (`getJob`, `listJobs`, `status`, `waitFor`) and `cancel` takes
  the owner and returns nothing for another owner's job.
- Jobs have no foreign key to their owner, because owners are of several
  kinds. Whoever deletes an owner calls `cancelOwner(owner)`, which cancels
  its live jobs and removes its schedules (a no-op for an owner with none). A handler that finds its owner
  gone throws a `PermanentJobError`.

## API

`getServerJobs()` returns the server's `Jobs`; `createJobs()` builds one over
any connection (tests, scripts).

| Call                                                                                  | Does                                                                                                            |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `enqueue(type, {owner, payload, key?, runAt?, rerunIfRunning?})`                      | Queues a job or joins the live one with the same key. Returns `{jobId, joined}`.                                |
| `waitFor(jobId, owner, {timeoutMs, signal?})`                                         | Resolves `{timedOut, job}` when the job finishes or the wait ends. The job keeps running.                       |
| `cancel(jobId, owner)`                                                                | Cancels a queued job, or asks a running one to stop.                                                            |
| `schedule({id, type, owner, payload, key?, everyMs \| cron, timezone?, firstRunAt?})` | Creates or updates a schedule: an interval or a cron expression.                                                |
| `unschedule(id, owner)`, `cancelOwner(owner)`                                         | Removes a schedule; cancels everything an owner has.                                                            |
| `listSchedules(type)`                                                                 | Every schedule of a type, across owners (`{id, owner, key}`): for startup reconciliation, never a request path. |
| `getJob`, `listJobs`, `status(owner, type, key)`                                      | Owner-scoped views. `status` gives state, last success, last failure, the error, and the next run.              |
| `health()`                                                                            | Aggregate counts for `/health`.                                                                                 |

Joining rules: joining a queued job moves its `run_at` earlier when the new
request is sooner (an on-demand refresh skips a pending backoff), never later.
With `rerunIfRunning`, joining a running job makes it run once more after it
succeeds; use this for a webhook saying new data arrived mid-run. Joining a
running job whose cancel was requested always asks for a rerun: once the
cancel lands, the job is queued again with a fresh attempt count, so a "Sync
now" pressed right after a cancel is not lost. A rerun of a running job
(either kind) uses the payload the job was first queued with and runs as soon
as the current run ends; the joining request's own `payload` and `runAt` are
ignored. A cancel requested after a rerun drops the rerun.

Schedules use the same keys: give a schedule and on-demand enqueues the same
`key` and they coalesce. A schedule that was due several times while the
server was down runs once, then continues a whole interval after that run.
A schedule takes either `everyMs` (at least 1 s) or `cron` with an optional
IANA `timezone` (default: the server's). Cron expressions have five fields, or
six with seconds first, and are evaluated by
[croner](https://github.com/Hexagon/croner) (pinned, no dependencies of its
own). An invalid expression or timezone fails `schedule()`. A stored schedule
that cannot be evaluated (written by another version) is skipped for an hour;
other schedules still run. The console line names only its type and owner
kind; the schedule id goes to the debug channel. `schedule()` on an existing id
updates it but keeps its next run (it can only move earlier), so
`firstRunAt` applies only when the schedule is created. `runAt` and
`firstRunAt` must be whole epoch milliseconds. A cron schedule
first runs at its next matching time; after downtime it runs once, then at the
next matching time after now. Daylight-saving changes follow croner's rules.

## Errors and Logs

Stored and shown errors are `{code, action, message}`:

- `RetryableJobError({code, message?, retryAfterMs?})` retries.
- `PermanentJobError({code, action?, message?})` stops; `action` says what the
  user must do (for example `reauthorize`, `reconnect`, `fix_input`).
- Any other thrown value is retried and stored only as `JOB_FAILED` with a
  generic message. Its text never reaches the database or the console, because
  provider and library errors can carry tokens or amounts.
- `code` must match `[A-Za-z0-9_.-]{1,64}` and `action` `[a-z_]{1,32}`;
  messages are cut to 200 characters. Write messages yourself; never pass a
  provider's message through.
- Console lines carry only the job type, id, attempt, outcome, and code. Full
  errors go to the `actual-sensitive:jobs` debug channel, which is off unless
  `DEBUG` enables it.

Framework codes: `TIMED_OUT`, `WORKER_LOST`, `JOB_FAILED`, and
`OWNER_INACTIVE` and `OWNER_CHECK_FAILED` (see Owners), and `INVALID_PAYLOAD` (a stored payload the job's current `parsePayload`
rejects; it fails without retrying).

## Health

`GET /health` adds `jobs` when a job type is registered. With none, the
route is exactly as in stock Actual and runs no query. It needs no session,
so `jobs` holds only aggregates: whether jobs are enabled and the worker is running, the
registered types, queued and running counts, `overdue` (due for over five
minutes, or running on an expired lease), `overrunning` (handlers in this
process still running past their timeout), `dead` and `failed` counts for the
last 24 hours, and the last scheduler tick. No owners, keys, or errors. The
counts read only live and recently finished rows through the `jobs_finished`
index, so they stay cheap as finished jobs pile up before pruning exists.

## Storage

Tables `jobs`, `job_runs`, and `job_schedules` (migration
`1796808600000-jobs`). A schedule row holds `every_ms` or `cron` and
`timezone`, never both. Times are epoch milliseconds. Finished jobs are kept;
pruning is not implemented yet. The migration was edited before merge to add
the `jobs_finished` index, so a dev database migrated from an earlier
checkout of the branch lacks it (only a slower `/health`); nothing was
deployed with the earlier version.

## Tests

`src/jobs/jobs.test.ts` runs on real SQLite files with a fake clock: restart
recovery, two workers on separate connections, a run kept leased past its
lease length, a stalled worker that must not rerun its own job, a stale run
aborted and its result dropped after another worker took over, a stale
payload, two separate processes
claiming 200 jobs (fails when the claim's `state = 'queued'` guard is
removed; that guard is what prevents a double claim, and the test cannot tell
whether `IMMEDIATE` is there), lease expiry after a
crash, backoff and the attempt cap, cron schedules in a timezone with
downtime catch-up, invalid cron, `retryAfterMs`, permanent errors, error
redaction, timeouts, a handler ignoring its timeout, cancellation, an
enqueue after a cancel, shutdown, schedules across a restart, a broken
schedule beside a healthy one, invalid run times,
owner scoping, `waitFor`, `afterOutcome` (fired only after the result is
recorded; not while stopping; an async hook's rejection caught), and the
disabled state. `runtime.test.ts` covers the
server registry.

## Not Yet

- Pruning old finished jobs and runs.
- An authenticated status route and a UI: add them with their first caller.
- A separate worker process.
