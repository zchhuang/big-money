// Reading stored alert payloads back into their types. A payload that does
// not match its type (written by another version) is refused, never guessed.
import { isBackupProblem } from '#backups/problems';
import type { ConnectionHealthState } from '#connectors/health';
import type { ConnectorAction } from '#connectors/models';
import { actionMessages } from '#connectors/refresh';

import type { AlertPayloads, AlertType } from './models';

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
  if (
    (reason !== 'failed' && reason !== 'stale') ||
    lastSuccessAt === undefined ||
    lastFailureAt === undefined ||
    code === undefined
  ) {
    throw new Error('alert-payload-invalid');
  }
  return { reason, lastSuccessAt, lastFailureAt, code };
}

const parsers: { [T in AlertType]: (raw: unknown) => AlertPayloads[T] } = {
  'connection.attention': connectionAttention,
  'backup.attention': backupAttention,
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
