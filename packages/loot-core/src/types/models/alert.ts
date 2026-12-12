// Alerts as the sync server's inbox reports them for the signed-in person's
// financial profile (docs/big-money/ALERTS.md). An alert is raised once for
// the profile; read and dismissed are this person's own.
import type {
  BankConnectionAction,
  BankConnectionHealth,
} from './bank-connection';

export type AlertSeverity = 'info' | 'warning' | 'action';

/**
 * A bank connection needs the person. The same machine fields as the
 * connection's health on Bank Sync, so the inbox words it the same way.
 */
export type ConnectionAttentionAlert = {
  type: 'connection.attention';
  payload: {
    provider: string;
    connectionId: string;
    institutionName: string | null;
    state: BankConnectionHealth['state'];
    action: BankConnectionAction | null;
    code: string | null;
  };
};

/**
 * What went wrong with a backup, from a closed set; the server's
 * `backups/problems.ts` gives each one fixed phrase, and the inbox says the
 * same.
 */
export type BackupProblem = 'key' | 'folder' | 'space' | 'access' | 'other';

/**
 * The server's scheduled backups need its owner: the last run failed for
 * good, or none succeeded in 48 hours. Raised only for the server owner's
 * personal profile. Times and a problem code only, never a path.
 */
export type BackupAttentionAlert = {
  type: 'backup.attention';
  payload: {
    reason: 'failed' | 'stale';
    lastSuccessAt: string | null;
    lastFailureAt: string | null;
    /** For `failed`: what went wrong. */
    code: BackupProblem | null;
  };
};

export type AlertEntity = (ConnectionAttentionAlert | BackupAttentionAlert) & {
  id: string;
  severity: AlertSeverity;
  state: 'open' | 'resolved';
  /** When this occurrence opened. */
  openedAt: string;
  lastSeenAt: string;
  /** When it opened or what it says last changed. */
  changedAt: string;
  resolvedAt: string | null;
  isRead: boolean;
  isDismissed: boolean;
};

export type AlertInbox = {
  /** False when the server has alerts off (Plaid is not configured). */
  enabled: boolean;
  /** Open alerts first, then those resolved in the last 30 days. */
  alerts: AlertEntity[];
  /** Open, not dismissed, and not read by this person. */
  unread: number;
};
