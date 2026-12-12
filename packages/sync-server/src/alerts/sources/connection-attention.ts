import type { AlertDraft, AlertSeverity, SourceReport } from '#alerts/models';
// `connection.attention`: a bank connection needs the person. Pure: it reads
// the same `ConnectionHealth` Bank Sync shows (connectors/health.ts), so the
// alert is open exactly while the connection row asks for something.
import type { ConnectionHealth } from '#connectors/health';

export type ConnectionFacts = {
  provider: string;
  connectionId: string;
  institution: { name: string | null };
  health: ConnectionHealth;
};

export function connectionKey(provider: string, connectionId: string) {
  return `${provider}:${connectionId}`;
}

type Verdict = { severity: AlertSeverity; reason: string };

/**
 * - `action_needed`: refreshing stopped. An `action` alert when the person
 *   can fix it; a `warning` when the action is `wait` (the source kept
 *   failing and there is nothing for them to do).
 * - `reauthorize_soon` on a connection still collecting: sign in before it
 *   stops.
 * - `stale`: refreshes stopped arriving with no failure to show.
 * - `healthy`: nothing; an open alert resolves.
 * - `pending`, `refreshing`, `retrying`: not judged yet. An open alert stays
 *   as it is, so a retry or a running refresh does not resolve it early.
 *
 * The reason is what the alert tells the person, so it, not the health's
 * state, is the variant: a "sign in soon" alert stays one alert while
 * refreshes come and go underneath it.
 */
function judge(health: ConnectionHealth): Verdict | 'clear' | 'unknown' {
  if (health.state === 'action_needed') {
    const action = health.action ?? 'wait';
    return {
      severity: action === 'wait' ? 'warning' : 'action',
      reason: action,
    };
  }
  if (health.action === 'reauthorize_soon') {
    return { severity: 'warning', reason: 'reauthorize_soon' };
  }
  if (health.state === 'stale') return { severity: 'warning', reason: 'stale' };
  if (health.state === 'healthy') return 'clear';
  return 'unknown';
}

export function connectionAttention(
  connections: ConnectionFacts[],
): SourceReport<'connection.attention'> {
  const raised: AlertDraft<'connection.attention'>[] = [];
  const unknown: string[] = [];
  const subjects: string[] = [];
  for (const connection of connections) {
    const key = connectionKey(connection.provider, connection.connectionId);
    subjects.push(key);
    const verdict = judge(connection.health);
    if (verdict === 'unknown') {
      unknown.push(key);
      continue;
    }
    if (verdict === 'clear') continue;
    const { state, action, code } = connection.health;
    raised.push({
      type: 'connection.attention',
      dedupeKey: key,
      severity: verdict.severity,
      variant: `${verdict.severity}:${verdict.reason}`,
      payload: {
        provider: connection.provider,
        connectionId: connection.connectionId,
        institutionName: connection.institution.name,
        state,
        action,
        code,
      },
    });
  }
  return { type: 'connection.attention', subjects, raised, unknown };
}
