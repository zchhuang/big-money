// Reading stored alert payloads back into their types. A payload that does
// not match its type (written by another version) is refused, never guessed.
import { isBackupProblem } from '#backups/problems';
import type { ConnectionHealthState } from '#connectors/health';
import type { ConnectorAction } from '#connectors/models';
import { actionMessages } from '#connectors/refresh';
import type { Money } from '#financial/models';

import type {
  AlertPayloads,
  AlertType,
  BalanceLowEnding,
  BillEnding,
  BillReason,
  BudgetLevel,
  BudgetLimitEnding,
  HeldEnding,
} from './models';

const healthStates = new Set<string>([
  'pending',
  'healthy',
  'refreshing',
  'retrying',
  'stale',
  'action_needed',
]);
const actions = new Set<string>(Object.keys(actionMessages));

function field(raw: object, name: string): unknown {
  return name in raw ? Reflect.get(raw, name) : undefined;
}
function isHealthState(value: unknown): value is ConnectionHealthState {
  return typeof value === 'string' && healthStates.has(value);
}
function isAction(value: unknown): value is ConnectorAction {
  return typeof value === 'string' && actions.has(value);
}
function stringOrNull(value: unknown): string | null | undefined {
  if (value === null) return null;
  return typeof value === 'string' ? value : undefined;
}

function connectionAttention(
  raw: unknown,
): AlertPayloads['connection.attention'] {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('alert-payload-invalid');
  }
  const provider = field(raw, 'provider');
  const connectionId = field(raw, 'connectionId');
  const institutionName = stringOrNull(field(raw, 'institutionName'));
  const state = field(raw, 'state');
  const action = field(raw, 'action');
  const code = stringOrNull(field(raw, 'code'));
  if (
    typeof provider !== 'string' ||
    typeof connectionId !== 'string' ||
    institutionName === undefined ||
    !isHealthState(state) ||
    code === undefined
  ) {
    throw new Error('alert-payload-invalid');
  }
  if (action === null) {
    return {
      provider,
      connectionId,
      institutionName,
      state,
      action: null,
      code,
    };
  }
  if (!isAction(action)) throw new Error('alert-payload-invalid');
  return { provider, connectionId, institutionName, state, action, code };
}

function backupAttention(raw: unknown): AlertPayloads['backup.attention'] {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('alert-payload-invalid');
  }
  const reason = field(raw, 'reason');
  const lastSuccessAt = stringOrNull(field(raw, 'lastSuccessAt'));
  const lastFailureAt = stringOrNull(field(raw, 'lastFailureAt'));
  const rawCode = field(raw, 'code');
  const code =
    rawCode === null ? null : isBackupProblem(rawCode) ? rawCode : undefined;
  const skipped = field(raw, 'skipped');
  if (
    (reason !== 'failed' && reason !== 'stale' && reason !== 'no-key') ||
    lastSuccessAt === undefined ||
    lastFailureAt === undefined ||
    code === undefined ||
    (skipped !== undefined &&
      (typeof skipped !== 'number' ||
        !Number.isSafeInteger(skipped) ||
        skipped < 1))
  ) {
    throw new Error('alert-payload-invalid');
  }
  return {
    reason,
    lastSuccessAt,
    lastFailureAt,
    code,
    ...(typeof skipped === 'number' ? { skipped } : {}),
  };
}

function isCurrency(raw: unknown): raw is { code: string; scale: number } {
  if (typeof raw !== 'object' || raw === null) return false;
  const code = field(raw, 'code');
  const scale = field(raw, 'scale');
  return (
    typeof code === 'string' &&
    /^[A-Z]{3}$/.test(code) &&
    typeof scale === 'number' &&
    Number.isInteger(scale) &&
    scale >= 0 &&
    scale <= 8
  );
}

function readMoney(raw: unknown): Money {
  const minor =
    typeof raw === 'object' && raw !== null ? field(raw, 'minor') : undefined;
  if (
    !isCurrency(raw) ||
    typeof minor !== 'string' ||
    !/^-?\d{1,30}$/.test(minor)
  ) {
    throw new Error('alert-payload-invalid');
  }
  return { code: raw.code, scale: raw.scale, minor };
}

function channelStopped(raw: unknown): AlertPayloads['channel.push_stopped'] {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('alert-payload-invalid');
  }
  const channelId = field(raw, 'channelId');
  const userId = field(raw, 'userId');
  const label = field(raw, 'label');
  if (
    typeof channelId !== 'string' ||
    typeof userId !== 'string' ||
    typeof label !== 'string'
  ) {
    throw new Error('alert-payload-invalid');
  }
  return { channelId, userId, label };
}

function balanceLow(raw: unknown): AlertPayloads['balance.low'] {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('alert-payload-invalid');
  }
  const accountId = field(raw, 'accountId');
  const accountName = field(raw, 'accountName');
  const asOf = field(raw, 'asOf');
  if (
    typeof accountId !== 'string' ||
    typeof accountName !== 'string' ||
    typeof asOf !== 'string' ||
    Number.isNaN(Date.parse(asOf))
  ) {
    throw new Error('alert-payload-invalid');
  }
  return {
    accountId,
    accountName,
    balance: readMoney(field(raw, 'balance')),
    threshold: readMoney(field(raw, 'threshold')),
    recoversAt: readMoney(field(raw, 'recoversAt')),
    asOf,
    ...lowEnded(field(raw, 'ended')),
  };
}

function lowEnded(ended: unknown): { ended?: BalanceLowEnding } {
  if (ended === undefined) return {};
  if (
    ended === 'recovered' ||
    ended === 'unwatched' ||
    ended === 'turned-off'
  ) {
    return { ended };
  }
  throw new Error('alert-payload-invalid');
}

function isLevel(value: unknown): value is BudgetLevel {
  return value === 'close' || value === 'over';
}

function limitEnded(ended: unknown): { ended?: BudgetLimitEnding } {
  if (ended === undefined) return {};
  if (ended === 'within' || ended === 'month-over' || ended === 'turned-off') {
    return { ended };
  }
  throw new Error('alert-payload-invalid');
}

function budgetLimit(raw: unknown): AlertPayloads['budget.limit'] {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('alert-payload-invalid');
  }
  const budgetId = field(raw, 'budgetId');
  const month = field(raw, 'month');
  const categoryId = stringOrNull(field(raw, 'categoryId'));
  const categoryName = stringOrNull(field(raw, 'categoryName'));
  const level = field(raw, 'level');
  const told = field(raw, 'told');
  const asOf = field(raw, 'asOf');
  if (
    typeof budgetId !== 'string' ||
    typeof month !== 'string' ||
    !/^\d{4}-\d{2}$/.test(month) ||
    categoryId === undefined ||
    categoryName === undefined ||
    !isLevel(level) ||
    !isLevel(told) ||
    typeof asOf !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(asOf)
  ) {
    throw new Error('alert-payload-invalid');
  }
  return {
    budgetId,
    month,
    categoryId,
    categoryName,
    level,
    spent: readMoney(field(raw, 'spent')),
    limit: readMoney(field(raw, 'limit')),
    due: readMoney(field(raw, 'due')),
    asOf,
    told,
    ...limitEnded(field(raw, 'ended')),
  };
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isStrings(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every(entry => typeof entry === 'string')
  );
}

function heldAttention(raw: unknown): AlertPayloads['held.attention'] {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('alert-payload-invalid');
  }
  const budgetId = field(raw, 'budgetId');
  const count = field(raw, 'count');
  const accountNames = field(raw, 'accountNames');
  const asOf = field(raw, 'asOf');
  const told = field(raw, 'told');
  const news = field(raw, 'news');
  if (
    typeof budgetId !== 'string' ||
    !isCount(count) ||
    !isStrings(accountNames) ||
    typeof asOf !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(asOf) ||
    !isStrings(told) ||
    !isCount(news)
  ) {
    throw new Error('alert-payload-invalid');
  }
  return {
    budgetId,
    count,
    accountNames,
    asOf,
    told,
    news,
    ...settledOrOff(field(raw, 'ended')),
  };
}

function isReason(value: unknown): value is BillReason {
  return value === 'low' || value === 'overdue';
}

/** How an alert the app reports of can end: a bill, or held-back changes. */
function settledOrOff(ended: unknown): { ended?: BillEnding & HeldEnding } {
  if (ended === undefined) return {};
  if (ended === 'settled' || ended === 'turned-off') return { ended };
  throw new Error('alert-payload-invalid');
}

function billAttention(raw: unknown): AlertPayloads['bill.attention'] {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('alert-payload-invalid');
  }
  const budgetId = field(raw, 'budgetId');
  const scheduleId = field(raw, 'scheduleId');
  const name = field(raw, 'name');
  const date = field(raw, 'date');
  const reason = field(raw, 'reason');
  const amount = field(raw, 'amount');
  const isAbout = field(raw, 'isAbout');
  const accountName = stringOrNull(field(raw, 'accountName'));
  const short = field(raw, 'short');
  const asOf = field(raw, 'asOf');
  const told = field(raw, 'told');
  if (
    typeof budgetId !== 'string' ||
    typeof scheduleId !== 'string' ||
    typeof name !== 'string' ||
    typeof date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !isReason(reason) ||
    !isReason(told) ||
    typeof isAbout !== 'boolean' ||
    accountName === undefined ||
    typeof asOf !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(asOf)
  ) {
    throw new Error('alert-payload-invalid');
  }
  return {
    budgetId,
    scheduleId,
    name,
    date,
    reason,
    amount: amount === null ? null : readMoney(amount),
    isAbout,
    accountName,
    short: short === null ? null : readMoney(short),
    asOf,
    told,
    ...settledOrOff(field(raw, 'ended')),
  };
}

function largeBatch(raw: object): AlertPayloads['transaction.large'] {
  const provider = field(raw, 'provider');
  const connectionId = field(raw, 'connectionId');
  const institutionName = field(raw, 'institutionName');
  const ids = field(raw, 'transactionIds');
  if (
    typeof provider !== 'string' ||
    typeof connectionId !== 'string' ||
    (institutionName !== null && typeof institutionName !== 'string') ||
    !Array.isArray(ids) ||
    ids.length === 0 ||
    !ids.every(id => typeof id === 'string')
  ) {
    throw new Error('alert-payload-invalid');
  }
  return {
    kind: 'batch',
    provider,
    connectionId,
    institutionName:
      typeof institutionName === 'string' ? institutionName : null,
    transactionIds: ids.map(String),
  };
}

function transactionLarge(raw: unknown): AlertPayloads['transaction.large'] {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('alert-payload-invalid');
  }
  const kind = field(raw, 'kind');
  if (kind === 'batch') return largeBatch(raw);
  if (kind !== 'transaction') throw new Error('alert-payload-invalid');
  const strings = [
    'provider',
    'connectionId',
    'accountId',
    'accountName',
    'transactionId',
    'merchant',
    'date',
  ] as const;
  const values = strings.map(name => field(raw, name));
  const amount = field(raw, 'amount');
  const pending = field(raw, 'pending');
  const minor =
    typeof amount === 'object' && amount !== null
      ? field(amount, 'minor')
      : undefined;
  if (
    !values.every(value => typeof value === 'string') ||
    !/^\d{4}-\d{2}-\d{2}$/.test(String(field(raw, 'date'))) ||
    !isCurrency(amount) ||
    typeof minor !== 'string' ||
    !/^-?\d{1,30}$/.test(minor) ||
    typeof pending !== 'boolean'
  ) {
    throw new Error('alert-payload-invalid');
  }
  const [
    provider,
    connectionId,
    accountId,
    accountName,
    transactionId,
    merchant,
    date,
  ] = values as string[];
  return {
    kind: 'transaction',
    provider,
    connectionId,
    accountId,
    accountName,
    transactionId,
    amount: { code: amount.code, scale: amount.scale, minor },
    merchant,
    date,
    pending,
  };
}

function backupKeyChanged(raw: unknown): AlertPayloads['backup.key-changed'] {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('alert-payload-invalid');
  }
  const changedAt = field(raw, 'changedAt');
  if (typeof changedAt !== 'string' || Number.isNaN(Date.parse(changedAt))) {
    throw new Error('alert-payload-invalid');
  }
  return { changedAt };
}

const parsers: { [T in AlertType]: (raw: unknown) => AlertPayloads[T] } = {
  'connection.attention': connectionAttention,
  'backup.attention': backupAttention,
  'backup.key-changed': backupKeyChanged,
  'transaction.large': transactionLarge,
  'balance.low': balanceLow,
  'budget.limit': budgetLimit,
  'bill.attention': billAttention,
  'held.attention': heldAttention,
  'channel.push_stopped': channelStopped,
};

export function isAlertType(value: unknown): value is AlertType {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(parsers, value)
  );
}

export function parseAlertPayload<T extends AlertType>(
  type: T,
  raw: unknown,
): AlertPayloads[T] {
  return parsers[type](raw);
}
