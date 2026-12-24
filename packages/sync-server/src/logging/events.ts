// Every line the server can log, and everything a line may hold. A value that
// is not listed here cannot be logged (docs/big-money/LOGS.md explains each
// line to the owner; change both together).
import {
  codePlace,
  count,
  counts,
  flag,
  jobCode,
  migrationName,
  modelName,
  oneOf,
  plaidRequestId,
  reason,
  reasons,
  routePattern,
  shortId,
  systemCode,
  upperCode,
  version,
} from './fields';
import type { Field } from './fields';

const PRODUCTS = [
  'accounts',
  'transactions',
  'investments',
  'investment_activity',
  'liabilities',
] as const;

/** Why a transaction was not asked about (inference/merchants.ts). */
export const SKIP_REASONS = [
  'not-on-record',
  'removed',
  'zero',
  'own-transfer',
  'transfer',
  'transfer-unknown',
  'no-merchant',
  'person',
  'not-recognized',
  'names-anyone',
  'no-name',
] as const;

const AI_REASONS = [
  'off',
  'not-allowed',
  'rate-limited',
  'unavailable',
  'invalid-output',
] as const;

const AI_PROBLEMS = [
  'consent-needed',
  'key-missing',
  'key-refused',
  'billing',
  'model-missing',
  'model-unknown',
  'address-missing',
  'address-not-local',
  'address-owner-only',
  'redirected',
  'timeout',
  'unreachable',
  'provider-error',
  'request-refused',
  'daily-cap',
  'provider-quota',
  'provider-busy',
  'too-large',
  'malformed',
  'cut-short',
] as const;

const AI_TASKS = [
  'connection-test',
  'categorize',
  'categorize-names',
  'suggest-names',
  'suggest-any-names',
] as const;

export const PLAID_CALLS = [
  'linkTokenCreate',
  'linkTokenGet',
  'itemPublicTokenExchange',
  'itemGet',
  'itemRemove',
  'accountsGet',
  'transactionsSync',
  'investmentsHoldingsGet',
  'investmentsTransactionsGet',
  'liabilitiesGet',
  'authGet',
  'identityGet',
  'webhookVerificationKeyGet',
] as const;

const JOB_TYPES = [
  'alerts.deliver',
  'alerts.evaluate',
  'alerts.sweep',
  'backups.offsite',
  'backups.run',
  'connectors.refresh',
  'market-data.refresh',
  'market-data.backfill',
  'plaid.activity-backfill',
  'plaid.link-finish',
] as const;

/** What the app says about a round, besides counts. */
export const APP_TRIGGERS = ['review', 'chosen', 'arrivals'] as const;
export const APP_STEPS = ['asked', 'applied'] as const;
export const APP_STOPS = [
  ...AI_REASONS,
  'no-server',
  'too-many-categories',
] as const;

const error = {
  error: oneOf(
    'Error',
    'AbortError',
    'AggregateError',
    'AxiosError',
    'BackupError',
    'PayloadTooLargeError',
    'RangeError',
    'ReferenceError',
    'SqliteError',
    'SyntaxError',
    'TimeoutError',
    'TypeError',
  ),
  /** Where it was thrown, in our own code. */
  at: codePlace,
  errno: systemCode,
};

export const EVENTS = {
  'server.start': {
    version,
    node: version,
    mode: oneOf('production', 'development', 'test'),
  },
  'server.features': {
    plaid: oneOf('off', 'sandbox', 'production', 'invalid'),
    backups: oneOf('on', 'off', 'no-key'),
    offsite: oneOf('on', 'off'),
  },
  'server.ready': { port: count, ms: count },
  'server.stop': { signal: oneOf('SIGTERM', 'SIGINT') },
  /** An error nothing expected. `fatal` ended the server. */
  'server.error': {
    where: oneOf(
      'request',
      'uncaught',
      'rejection',
      'startup',
      'migration',
      'sync',
      'file-write',
      'plaid',
      'financial',
      'inference',
      'alerts',
      'refresh',
      'backup',
      'market-data',
      'watchlists',
      'trade-orders',
    ),
    fatal: flag,
    ...error,
  },

  'migration.run': { name: migrationName, direction: oneOf('up', 'down') },
  'migration.done': { ran: count, ms: count },

  'http.request': {
    method: oneOf('GET', 'POST', 'PATCH', 'PUT', 'DELETE'),
    route: routePattern,
    status: count,
    ms: count,
    /** The client went away before the answer was finished. */
    aborted: flag,
    reason,
  },

  'job.queued': { type: oneOf(...JOB_TYPES), queued: shortId, joined: flag },
  'job.start': { type: oneOf(...JOB_TYPES), attempt: count },
  'job.end': {
    type: oneOf(...JOB_TYPES),
    attempt: count,
    outcome: oneOf(
      'succeeded',
      'error',
      'timed_out',
      'cancelled',
      'interrupted',
      'lost',
    ),
    code: jobCode,
    /** What happens next: tried again, or given up. */
    next: oneOf('retry', 'failed', 'dead'),
    retry_s: count,
    ms: count,
  },

  'plaid.call': {
    call: oneOf(...PLAID_CALLS),
    outcome: oneOf('ok', 'failed', 'stopped'),
    ms: count,
    status: count,
    error_type: upperCode,
    error_code: upperCode,
    request_id: plaidRequestId,
    errno: systemCode,
  },
  'plaid.link': {
    sessions: count,
    finished: count,
    step: upperCode,
    view: upperCode,
    error_type: upperCode,
    error_code: upperCode,
    exit: upperCode,
  },
  'plaid.webhook': {
    outcome: oneOf('new', 'duplicate', 'unknown', 'refused', 'off'),
    type: upperCode,
    code: upperCode,
    error: error.error,
    at: codePlace,
  },
  /** Linked, or signed in to again. */
  'bank.linked': {},
  'bank.removed': {},
  'bank.refresh': {
    outcome: oneOf('collected', 'failed', 'stopped'),
    collected: counts(...PRODUCTS),
    skipped: reasons(
      [...PRODUCTS],
      ['not_configured', 'not_supported', 'not_ready', 'not_due', 'failed'],
    ),
    code: upperCode,
    action: oneOf(
      'wait',
      'reauthorize',
      'reauthorize_soon',
      'reconnect',
      'fix_input',
      'unsupported',
      'configuration',
      'user_input',
    ),
    retryable: flag,
    ...error,
    ms: count,
  },
  /** What was read from the bank, joined to the records kept here. */
  'bank.ingest': {
    outcome: oneOf('ok', 'failed'),
    accounts: count,
    created: count,
    updated: count,
    unchanged: count,
    removed: count,
    ignored: count,
    rejected: count,
    reason,
  },

  'ai.round': {
    task: oneOf(...AI_TASKS),
    version: count,
    provider: oneOf('gemini', 'local'),
    model: modelName,
    asked: count,
    skipped: count,
    skipped_why: counts(...SKIP_REASONS),
    answered: count,
    abstained: count,
    invalid: count,
    /** Not reached, because of `stopped`. */
    left: count,
    /** Questions sent to the model now, and answered from memory. */
    sent: count,
    remembered: count,
    categories: count,
    stopped: oneOf(...AI_REASONS),
    problem: oneOf(...AI_PROBLEMS),
    round: shortId,
    ms: count,
  },
  'ai.call': {
    task: oneOf(...AI_TASKS),
    version: count,
    provider: oneOf('gemini', 'local'),
    model: modelName,
    outcome: oneOf('ok', ...AI_REASONS),
    problem: oneOf(...AI_PROBLEMS),
    items: count,
    tokens_in: count,
    tokens_out: count,
    ms: count,
  },
  /** What the app did before and after a round, which only it knows. */
  'ai.app': {
    step: oneOf(...APP_STEPS),
    trigger: oneOf(...APP_TRIGGERS),
    waiting: count,
    by_rule: count,
    suggested: count,
    applied: count,
    failed: count,
    left: count,
    stopped: oneOf(...APP_STOPS),
    round: shortId,
  },

  /** One request to a market-data provider. Never a ticker or a query. */
  'market.request': {
    provider: oneOf('tiingo', 'alphavantage'),
    call: oneOf('search', 'quote', 'meta', 'daily', 'intraday'),
    /** `refused`: our own limit, so nothing was sent. */
    outcome: oneOf('ok', 'failed', 'refused'),
    code: upperCode,
    status: count,
    symbols: count,
    ms: count,
  },
  /** One nightly refresh of daily prices, by what became of each ticker. */
  'market.refresh': {
    kind: oneOf('nightly', 'backfill'),
    symbols: count,
    current: count,
    updated: count,
    backfilled: count,
    failed: count,
    ms: count,
  },

  'backup.written': {
    when: oneOf('scheduled', 'before-upgrade'),
    bytes: count,
    ms: count,
  },
  'backup.pruned': { removed: count, failed: count },
} as const satisfies Record<string, Record<string, Field<unknown>>>;

export type EventName = keyof typeof EVENTS;
type ValueOf<F> = F extends Field<infer T> ? T : never;
export type FieldsOf<E extends EventName> = {
  [K in keyof (typeof EVENTS)[E]]?: ValueOf<(typeof EVENTS)[E][K]> | null;
};
