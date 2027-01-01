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

/**
 * Spending is close to a budget, or over it. One alert for each category and
 * month (or the month as a whole); it changes as the spending does.
 */
export type BudgetLimitAlert = {
  type: 'budget.limit';
  payload: {
    /** The budget's file on the server. */
    budgetId: string;
    /** YYYY-MM */
    month: string;
    /** Null for the month as a whole. */
    categoryId: string | null;
    categoryName: string | null;
    level: 'close' | 'over';
    spent: AlertMoney;
    limit: AlertMoney;
    /** Scheduled payments still to come; zero for a category. */
    due: AlertMoney;
    /** The person's own day when it was worked out, YYYY-MM-DD. */
    asOf: string;
    /** The highest level they have been told of this month. */
    told: 'close' | 'over';
    /** Why a resolved alert ended. */
    ended?: 'within' | 'month-over' | 'turned-off';
  };
};

/** What the app found in the open budget, for the server to keep and tell. */
export type BudgetAlertReport = {
  /** The person's own day, YYYY-MM-DD. */
  today: string;
  currency: { code: string; scale: number };
  /** Everything close or over now; what is missing is neither. */
  crossings: Array<{
    categoryId: string | null;
    name: string | null;
    level: 'close' | 'over';
    spent: number;
    limit: number;
    due: number;
  }>;
};

/**
 * A bill needs the person: the account it is paid from looks too low for it,
 * or it is overdue. One alert for each date of a schedule.
 */
export type BillAttentionAlert = {
  type: 'bill.attention';
  payload: {
    /** The budget's file on the server. */
    budgetId: string;
    scheduleId: string;
    name: string;
    /** The day it is due, YYYY-MM-DD. */
    date: string;
    reason: 'low' | 'overdue';
    /** Positive; null when the schedule has none. */
    amount: AlertMoney | null;
    /** The amount is an estimate. */
    isAbout: boolean;
    /** The account it is paid from; null when the schedule names none. */
    accountName: string | null;
    /** For `low`: what the account would lack once it is paid. */
    short: AlertMoney | null;
    /** The person's own day when it was worked out, YYYY-MM-DD. */
    asOf: string;
    /** The last of the two they have been told: overdue comes after low. */
    told: 'low' | 'overdue';
    /** Why a resolved alert ended. */
    ended?: 'settled' | 'turned-off';
  };
};

/** The bills the app found in the open budget that need the person. */
export type BillAlertReport = {
  /** The person's own day, YYYY-MM-DD. */
  today: string;
  currency: { code: string; scale: number };
  bills: Array<{
    scheduleId: string;
    date: string;
    name: string;
    reason: 'low' | 'overdue';
    amount: number | null;
    isAbout: boolean;
    accountName: string | null;
    short: number | null;
  }>;
  /** Bills nothing can be said of now: what was told of them stands. */
  unchecked: Array<{ scheduleId: string; date: string }>;
};

/**
 * Bank sync holds changes back that only the person can let in. One alert for
 * a budget, however many it holds.
 */
export type HeldAttentionAlert = {
  type: 'held.attention';
  payload: {
    /** The budget's file on the server. */
    budgetId: string;
    /** How many changes are held back now. */
    count: number;
    /** The names of the accounts they are in, where known. */
    accountNames: string[];
    /** The person's own day when it was worked out, YYYY-MM-DD. */
    asOf: string;
    /** What was told of already. */
    told: string[];
    /** How many times something new was told. */
    news: number;
    /** Why a resolved alert ended. */
    ended?: 'settled' | 'turned-off';
  };
};

/** What the app found bank sync holds back in the open budget. */
export type HeldAlertReport = {
  /** The person's own day, YYYY-MM-DD. */
  today: string;
  held: Array<{
    /** What is told once: a transaction, or an account that is closed. */
    topic: string;
    accountName: string | null;
    /** How many changes it stands for. */
    count: number;
  }>;
};

/** One of this person's phones stopped receiving pushes (W10 M3). */
export type ChannelStoppedAlert = {
  type: 'channel.push_stopped';
  /** Whose phone it is; only they see this alert. */
  payload: { channelId: string; userId: string; label: string };
};

/** An exact amount: signed minor units of its currency. */
export type AlertMoney = { code: string; scale: number; minor: string };

/**
 * When to say that spending is close to a budget, or over it. Percentages of
 * the budget; null is never.
 */
export type BudgetAlertSettings = {
  close: number | null;
  over: number | null;
  /** The month as a whole too, not only its categories. */
  month: boolean;
  /** Categories with a `close` of their own; null is never anything. */
  categories: { categoryId: string; close: number | null }[];
};

/** What the profile chose to be told. */
export type ProfileAlertSettings = {
  /** `enabled` follows from the levels: off when both are never. */
  'budget.limit': { enabled: boolean } & BudgetAlertSettings;
  /** Absent from a server from before these alerts. */
  'bill.attention'?: { enabled: boolean };
  /** Absent from a server from before these alerts. */
  'held.attention'?: { enabled: boolean };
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
  /** When pushes wait, in `timezone`; null is none. */
  quietHours: { start: string; end: string } | null;
  /** What a push shows: amounts and merchants, or generic text. */
  lockScreen: 'detailed' | 'generic';
};

/** One of this person's phones (a Bark app). Never its keys. */
export type AlertChannel = {
  id: string;
  kind: 'bark';
  label: string;
  /** pending until a test push gets through; gone when Bark lost it. */
  state: 'pending' | 'active' | 'gone';
  createdAt: string;
  lastSuccessAt: string | null;
  lastDelivery: {
    kind: 'alert' | 'test';
    state: 'queued' | 'sent' | 'failed' | 'gone' | 'suppressed' | 'expired';
    at: string;
    errorCode: string | null;
  } | null;
};

/** Shown once, to type into Bark: Settings, Encryption. */
export type AlertChannelSecret = {
  algorithm: 'AES256';
  mode: 'GCM';
  key: string;
  iv: string;
};

export type AlertChannelTest = {
  status: 'sent' | 'gone' | 'retry' | 'failed';
  code: string | null;
};

export type AlertSettings = {
  profile: ProfileAlertSettings;
  person: PersonAlertSettings;
};

/** A change to the settings; what it leaves out stays as it is. */
export type AlertSettingsChange = {
  profile?: {
    'budget.limit'?: Partial<BudgetAlertSettings>;
    'bill.attention'?: { enabled: boolean };
    'held.attention'?: { enabled: boolean };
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
  | BudgetLimitAlert
  | BillAttentionAlert
  | HeldAttentionAlert
  | ChannelStoppedAlert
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
