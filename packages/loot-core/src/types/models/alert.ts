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
export type BackupProblem =
  | 'key'
  | 'folder'
  | 'space'
  | 'access'
  | 'offsite'
  | 'offsite-skipped'
  | 'other';

/**
 * The server's scheduled backups need its owner: the last run failed for
 * good, none succeeded in 48 hours, or no backup key is saved yet. Raised
 * only for the server owner's personal profile. Times and a problem code
 * only, never a path.
 */
export type BackupAttentionAlert = {
  type: 'backup.attention';
  payload: {
    /** `no-key`: on, but the owner has not saved a backup key yet. */
    reason: 'failed' | 'stale' | 'no-key';
    lastSuccessAt: string | null;
    lastFailureAt: string | null;
    /** For `failed`: what went wrong. */
    code: BackupProblem | null;
    /** For `offsite-skipped`: how many backups could not be uploaded. */
    skipped?: number;
  };
};

/**
 * The server owner replaced the backup key. Backups made before `changedAt`
 * still need the old private key. Raised only for the server owner.
 */
export type BackupKeyChangedAlert = {
  type: 'backup.key-changed';
  payload: { changedAt: string };
};

/**
 * A large outflow arrived (W10 M4.1). The amount is exact: signed minor
 * units of its currency, negative for money out.
 */
export type TransactionLargeAlert = {
  type: 'transaction.large';
  payload: LargeTransactionPayload | LargeBatchPayload;
};

export type LargeTransactionPayload = {
  kind: 'transaction';
  provider: string;
  connectionId: string;
  accountId: string;
  accountName: string;
  transactionId: string;
  amount: { code: string; scale: number; minor: string };
  merchant: string;
  /** The transaction's own date, YYYY-MM-DD. */
  date: string;
  pending: boolean;
};

/**
 * More large transactions arrived from one connection at once than are
 * raised one by one: the rest, as one alert.
 */
export type LargeBatchPayload = {
  kind: 'batch';
  provider: string;
  connectionId: string;
  institutionName: string | null;
  transactionIds: string[];
};

/** A watched account's balance is below the threshold set for it. */
export type BalanceLowAlert = {
  type: 'balance.low';
  payload: {
    accountId: string;
    accountName: string;
    balance: AlertMoney;
    threshold: AlertMoney;
    /** When the bank reported the balance (ISO). */
    asOf: string;
    /** The balance an open alert must reach to resolve (threshold + margin). */
    recoversAt: AlertMoney;
    /** Why a resolved alert ended. */
    ended?: 'recovered' | 'unwatched' | 'turned-off';
  };
};

/** An exact amount: signed minor units of its currency. */
export type AlertMoney = { code: string; scale: number; minor: string };

/** What the profile chose to be told. */
export type ProfileAlertSettings = {
  'transaction.large': { enabled: boolean; threshold: AlertMoney };
  'balance.low': {
    enabled: boolean;
    accounts: { accountId: string; threshold: AlertMoney }[];
  };
};

/** How alerts reach this person. */
export type PersonAlertSettings = {
  timezone: string | null;
  /** HH:MM in `timezone`. */
  summaryTime: string;
};

export type AlertSettings = {
  profile: ProfileAlertSettings;
  person: PersonAlertSettings;
};

/** A change to the settings; what it leaves out stays as it is. */
export type AlertSettingsChange = {
  profile?: {
    'transaction.large'?: Partial<ProfileAlertSettings['transaction.large']>;
    'balance.low'?: Partial<ProfileAlertSettings['balance.low']>;
  };
  person?: Partial<PersonAlertSettings>;
};

export type AlertEntity = (
  | ConnectionAttentionAlert
  | BackupAttentionAlert
  | BackupKeyChangedAlert
  | TransactionLargeAlert
  | BalanceLowAlert
) & {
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
