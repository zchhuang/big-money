import type {
  BankConnectionAction,
  BankConnectionHealth,
} from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

/** How long ago, compactly: `now`, `4m`, `3h`, `2d`. */
export function formatAge(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export type StatusTone = 'ok' | 'quiet' | 'attention' | 'error';

/** Signing in again is the fix; the row offers Reconnect. */
export function needsSignIn(action: BankConnectionAction | null) {
  return (
    action === 'reauthorize' ||
    action === 'reauthorize_soon' ||
    action === 'reconnect'
  );
}

function problem(t: TFunction, action: BankConnectionAction | null) {
  switch (action) {
    case 'reauthorize':
      return t('login expired');
    case 'reauthorize_soon':
      return t('login expires soon');
    case 'reconnect':
      return t('connection removed');
    case 'unsupported':
      return t('not supported');
    case 'configuration':
      return t('server setup needed');
    case 'user_input':
      return t('waiting for you');
    case 'fix_input':
      return t('data unreadable');
    default:
      return t('refresh failed');
  }
}

/**
 * The status at the right of a connection row, in DESIGN.md's Source Health
 * shape: `ok · 4m` when healthy, `! login expired` when it needs the user.
 * The tone is never the only signal: each status also has its own words.
 */
export function connectionStatus(
  t: TFunction,
  health: BankConnectionHealth,
  now: number,
): { label: string; tone: StatusTone } {
  switch (health.state) {
    case 'healthy':
      return {
        label: health.lastSuccessAt
          ? t('ok · {{age}}', { age: formatAge(health.lastSuccessAt, now) })
          : t('ok'),
        tone: 'ok',
      };
    case 'refreshing':
      return { label: t('refreshing…'), tone: 'quiet' };
    case 'pending':
      return { label: t('first refresh queued'), tone: 'quiet' };
    case 'retrying':
      return { label: t('retrying'), tone: 'attention' };
    case 'action_needed':
      return { label: `! ${problem(t, health.action)}`, tone: 'error' };
    default:
      return { label: health.state, tone: 'quiet' };
  }
}
