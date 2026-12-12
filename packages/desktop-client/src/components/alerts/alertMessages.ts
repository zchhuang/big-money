import type {
  AlertEntity,
  BankConnectionHealth,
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
function healthOf(alert: AlertEntity): BankConnectionHealth {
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

/**
 * An alert in the app's words. A connection alert uses the same functions
 * as its row on Bank Sync, so the two always say the same thing.
 */
export function describeAlert(
  t: TFunction,
  alert: AlertEntity,
  now: number,
): AlertText {
  const title = alert.payload.institutionName ?? t('Bank connection');
  if (alert.state === 'resolved' && alert.resolvedAt) {
    return {
      title,
      status: { label: t('resolved'), tone: 'ok' },
      hint: t('This connection is working again, or was removed.'),
      when: t('resolved {{age}} ago', {
        age: formatAge(t, alert.resolvedAt, now),
      }),
    };
  }
  const health = healthOf(alert);
  return {
    title,
    status: connectionStatus(t, health, now),
    hint: connectionHint(t, health),
    when:
      now - Date.parse(alert.openedAt) < 60_000
        ? t('since just now')
        : t('since {{age}} ago', { age: formatAge(t, alert.openedAt, now) }),
  };
}
