// Contracts for Big Money's background jobs. See docs/big-money/JOBS.md.

/**
 * Who a job acts for: a financial profile (W6; owns connections and financial
 * records), a budget file, or a person. The handler must build its stores from this scope, never
 * from the payload. `system` is for housekeeping that touches no one's data.
 */
export type JobOwner =
  | { kind: 'system' }
  | { kind: 'profile'; id: string }
  | { kind: 'file'; id: string }
  | { kind: 'user'; id: string };

export type JobOwnerKind = JobOwner['kind'];

/**
 * Answers whether an owner of one kind may still have jobs run for it (for a
 * profile: it exists and has an enabled member). Checked before every run.
 */
export type OwnerCheck = (id: string) => boolean;

export type JobState =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'dead'
  | 'cancelled';

/** What happened to one attempt. */
export type RunOutcome =
  | 'succeeded'
  | 'error'
  | 'timed_out'
  | 'cancelled'
  | 'lost'
  | 'interrupted';

/** A safe, actionable error: no secrets, payloads or provider messages. */
export type JobErrorInfo = {
  code: string;
  action: string | null;
  message: string | null;
};

export type JobContext<P> = {
  jobId: string;
  payload: P;
  owner: JobOwner;
  /** 1 for the first attempt. */
  attempt: number;
  /** Aborted on timeout, cancellation, lost lease and shutdown. */
  signal: AbortSignal;
};

export type JobDefinition<P> = {
  /** Namespaced name, for example `connectors.refresh`. */
  type: string;
  /** Validates stored or queued payloads; throw to reject. */
  parsePayload: (raw: unknown) => P;
  run: (ctx: JobContext<P>) => Promise<void>;
  timeoutMs?: number;
  /** Attempts before a retryable failure becomes `dead`. */
  maxAttempts?: number;
  backoff?: { baseMs: number; maxMs: number };
  /**
   * Called at most once, after an attempt's result is recorded, on this
   * worker only. Skipped when the result was dropped or not recorded, while
   * the worker is stopping, or if the process dies first; only follow-ups
   * that a schedule also covers belong here (JOBS.md). Must be quick; a
   * throw or a rejected promise is logged and ignored.
   */
  afterOutcome?: (event: AttemptOutcome) => void;
};

/** What `afterOutcome` is told about a recorded attempt. */
export type AttemptOutcome = {
  jobId: string;
  owner: JobOwner;
  outcome: RunOutcome;
};

export type EnqueueInput = {
  owner: JobOwner;
  payload: unknown;
  /**
   * Idempotency key: at most one queued or running job per type, owner and
   * key. A second enqueue joins it. Omit for a job that never coalesces.
   */
  key?: string;
  /** Epoch ms; defaults to now. Pulls a joined queued job earlier, never later. */
  runAt?: number;
  /** When joining a running job, run it once more after it finishes. */
  rerunIfRunning?: boolean;
};

export type EnqueueResult = { jobId: string; joined: boolean };

export type ScheduleInput = {
  /** Stable per owner; scheduling the same id again updates it. */
  id: string;
  type: string;
  owner: JobOwner;
  payload: unknown;
  /** Defaults to `schedule:<id>`. Share it with on-demand enqueues to coalesce. */
  key?: string;
  /**
   * Epoch ms of the first run for a new schedule. Defaults to now for an
   * interval and to the next matching time for a cron expression.
   */
  firstRunAt?: number;
} & (
  | { everyMs: number; cron?: never; timezone?: never }
  | {
      /** Five or six fields (seconds first), evaluated by croner. */
      cron: string;
      /** IANA name, for example `America/New_York`; defaults to the server's. */
      timezone?: string;
      everyMs?: never;
    }
);

export type JobView = {
  id: string;
  type: string;
  key: string;
  state: JobState;
  attempts: number;
  maxAttempts: number;
  runAt: string;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
  lastError: JobErrorInfo | null;
};

export type JobStatus = {
  state: JobState | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastError: JobErrorInfo | null;
  nextRunAt: string | null;
};

export type WaitResult = { timedOut: boolean; job: JobView | null };

/** Aggregate only: the health route is unauthenticated. */
export type JobsHealth = {
  enabled: boolean;
  running: boolean;
  types: string[];
  queued: number;
  runningJobs: number;
  /** Due for over five minutes, or running on an expired lease. */
  overdue: number;
  /**
   * Handlers in this process that ignored their timeout and are still
   * running. Each holds a worker slot until it stops.
   */
  overrunning: number;
  /** Finished in the last 24 hours. */
  dead: number;
  failed: number;
  lastTickAt: string | null;
};

export type Jobs = {
  enqueue: (type: string, input: EnqueueInput) => EnqueueResult;
  cancel: (jobId: string, owner: JobOwner) => boolean;
  /** Cancels every live job and removes every schedule of an owner. */
  cancelOwner: (owner: JobOwner) => void;
  schedule: (input: ScheduleInput) => void;
  unschedule: (id: string, owner: JobOwner) => boolean;
  /** Every schedule of a type, across owners; for startup reconciliation. */
  listSchedules: (
    type: string,
  ) => { id: string; owner: JobOwner; key: string }[];
  getJob: (jobId: string, owner: JobOwner) => JobView | null;
  listJobs: (
    owner: JobOwner,
    filter?: { type?: string; key?: string; limit?: number },
  ) => JobView[];
  status: (owner: JobOwner, type: string, key: string) => JobStatus;
  waitFor: (
    jobId: string,
    owner: JobOwner,
    options: { timeoutMs: number; signal?: AbortSignal },
  ) => Promise<WaitResult>;
  health: () => JobsHealth;
  start: () => void;
  stop: (options?: { graceMs?: number }) => Promise<void>;
};
