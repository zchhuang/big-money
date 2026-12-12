import type {
  AlertEntity,
  BackupProblem,
  BankConnectionHealth,
  ConnectionAttentionAlert,
} from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import {
  connectionHint,
  connectionStatus,
  formatAge,
} from '#components/banksync/connectionStatus';
import type { StatusTone } from '#components/banksync/connectionStatus';

export type AlertText = {
  title: string;
  status: { label: string; tone: StatusTone };
  /** What is wrong and what fixes it; null when nothing needs saying. */
  hint: string | null;
  /** When it opened, or when it was resolved. */
  when: string;
};

// The alert carries the connection's health fields as Bank Sync read them;
// the times Bank Sync shows beside them are not part of the alert.
function healthOf(alert: ConnectionAttentionAlert): BankConnectionHealth {
  const { state, action, code } = alert.payload;
  return {
    state,
    action,
    code,
    message: null,
    lastSuccessAt: null,
    lastFailureAt: null,
    nextRunAt: null,
  };
}

function since(t: TFunction, alert: AlertEntity, now: number): string {
  return now - Date.parse(alert.openedAt) < 60_000
    ? t('since just now')
    : t('since {{age}} ago', { age: formatAge(t, alert.openedAt, now) });
}

// The same fixed phrases the server logs (sync-server backups/problems.ts):
// never a path or a host name.
function backupProblemPhrase(t: TFunction, problem: BackupProblem): string {
  switch (problem) {
    case 'key':
      return t('The backup key is missing or not valid.');
    case 'folder':
      return t('No backup folder is set.');
    case 'space':
      return t('The backup folder is full.');
    case 'access':
      return t("The server can't write to the backup folder.");
    case 'other':
      return t('The backup could not be made.');
    default:
      problem satisfies never;
      return t('The backup could not be made.');
  }
}

/**
 * An alert in the app's words. A connection alert uses the same functions
 * as its row on Bank Sync, so the two always say the same thing.
 */
export function describeAlert(
  t: TFunction,
  alert: AlertEntity,
  now: number,
): AlertText {
  const resolved = alert.state === 'resolved' && alert.resolvedAt;
  const resolvedWhen = !resolved
    ? null
    : now - Date.parse(resolved) < 60_000
      ? t('resolved just now')
      : t('resolved {{age}} ago', { age: formatAge(t, resolved, now) });

  if (alert.type === 'backup.attention') {
    const title = t('Server backups');
    if (resolvedWhen) {
      return {
        title,
        status: { label: t('resolved'), tone: 'ok' },
        hint: t('Backups are working again.'),
        when: resolvedWhen,
      };
    }
    const { reason, code, lastSuccessAt } = alert.payload;
    const failed = reason === 'failed';
    const lastBackup = lastSuccessAt
      ? t('The last backup was {{age}} ago.', {
          age: formatAge(t, lastSuccessAt, now),
        })
      : t('No backup has been made yet.');
    return {
      title,
      status: failed
        ? { label: `! ${t('backup failed')}`, tone: 'error' }
        : { label: `! ${t('backup overdue')}`, tone: 'attention' },
      hint: `${failed ? `${backupProblemPhrase(t, code ?? 'other')} ` : ''}${lastBackup} ${t('Check the server log or /health for details.')}`,
      when: since(t, alert, now),
    };
  }

  const title = alert.payload.institutionName ?? t('Bank connection');
  if (resolvedWhen) {
    return {
      title,
      status: { label: t('resolved'), tone: 'ok' },
      hint: t('This connection is working again.'),
      when: resolvedWhen,
    };
  }
  const health = healthOf(alert);
  return {
    title,
    status: connectionStatus(t, health, now),
    hint: connectionHint(t, health),
    when: since(t, alert, now),
  };
}
