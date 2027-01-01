import type { BackupProblem } from '#backups/problems';
// Contracts for alerts (W10). See docs/big-money/ALERTS.md.
//
// An alert belongs to a financial profile and is raised once for it. Every
// member of the profile sees it; read and dismissed are per person.
import type { ConnectionHealthState } from '#connectors/health';
import type { ConnectorAction } from '#connectors/models';
import type { Money, Vault } from '#financial/models';

/**
 * The vault alerts need: sealing, plus a keyed one-way digest for the
 * dedupe keys that would otherwise name a transaction or an account.
 */
export type AlertVault = Vault & {
  digest(value: string, context: string): string;
};

/**
 * - `info`: worth knowing.
 * - `warning`: something will go wrong unless the person acts.
 * - `action`: something stopped working until the person acts.
 */
export type AlertSeverity = 'info' | 'warning' | 'action';

export type AlertState = 'open' | 'resolved';

/**
 * `connection.attention`: a bank connection needs the person, in the same
 * terms Bank Sync shows (`connectionHealth()`). It carries identifiers and
 * the health's machine fields only; the app words it with the same
 * functions as the connection row, so the two never disagree.
 */
export type ConnectionAttentionPayload = {
  provider: string;
  connectionId: string;
  institutionName: string | null;
  state: ConnectionHealthState;
  action: ConnectorAction | null;
  code: string | null;
};

/**
 * `backup.attention`: the server's scheduled backups need its owner (W8.2).
 * Server-wide, so it is raised only on the server owner's personal profile.
 * Times and a job error code only, never a path.
 */
export type BackupAttentionPayload = {
  /**
   * `failed`: the last run failed for good; `stale`: none in 48 hours;
   * `no-key`: backups are on but no backup key is saved yet (M2.1).
   */
  reason: 'failed' | 'stale' | 'no-key';
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  /** For `failed`: what went wrong, from a closed set with fixed phrases. */
  code: BackupProblem | null;
  /** For `offsite-skipped`: how many backups could not be uploaded. */
  skipped?: number;
};

/**
 * `transaction.large`: an outflow at or above the threshold arrived. What
 * the inbox shows of the charge; never an account number or the bank's raw
 * text beyond the description it already shows in the budget.
 */
/** One large transaction. */
export type LargeTransactionPayload = {
  kind: 'transaction';
  provider: string;
  connectionId: string;
  accountId: string;
  accountName: string;
  transactionId: string;
  /** Negative: an outflow, in the account's currency. */
  amount: Money;
  /** The merchant when the source names one, else the description. */
  merchant: string;
  /** The transaction's own calendar date (YYYY-MM-DD). */
  date: string;
  pending: boolean;
};

/**
 * More large transactions arrived from one connection in one evaluation
 * than are raised one by one (`LARGE_PER_EVALUATION`): the rest, together.
 */
export type LargeBatchPayload = {
  kind: 'batch';
  provider: string;
  connectionId: string;
  institutionName: string | null;
  /** The transactions this alert stands for, so none is raised later. */
  transactionIds: string[];
};

export type TransactionLargePayload =
  | LargeTransactionPayload
  | LargeBatchPayload;

/**
 * `backup.key-changed`: the server owner replaced the backup key (W8.2
 * M2.1). Backups made before `changedAt` still need the old private key.
 * Informational, raised once per change, for the owner only.
 */
export type BackupKeyChangedPayload = {
  changedAt: string;
};

/**
 * `balance.low`: a watched account's latest current balance is below the
 * threshold the profile set for it.
 */
export type BalanceLowPayload = {
  accountId: string;
  accountName: string;
  balance: Money;
  threshold: Money;
  /** When the bank reported the balance (ISO). */
  asOf: string;
  /**
   * The balance an open alert must reach to resolve: the threshold plus a
   * margin, so a balance hovering at the threshold keeps one alert.
   */
  recoversAt: Money;
  /** Why a resolved alert ended. */
  ended?: BalanceLowEnding;
};

export type BalanceLowEnding = 'recovered' | 'unwatched' | 'turned-off';

/** Most of a budget is spent early in the month, or more than all of it. */
export type BudgetLevel = 'close' | 'over';

/**
 * `budget.limit`: spending is close to a budget, or over it. One alert for
 * each category and month of a budget, or the month as a whole. Only the app
 * can read a budget, so it is the app that reports this.
 */
export type BudgetLimitPayload = {
  /** The budget's file. */
  budgetId: string;
  /** YYYY-MM */
  month: string;
  /** Null for the month as a whole. */
  categoryId: string | null;
  categoryName: string | null;
  level: BudgetLevel;
  spent: Money;
  limit: Money;
  /** Scheduled payments still to come; zero for a category. */
  due: Money;
  /** The person's own day when the app worked it out (YYYY-MM-DD). */
  asOf: string;
  /** The highest level told this month: it is not told again. */
  told: BudgetLevel;
  /** Why a resolved alert ended. */
  ended?: BudgetLimitEnding;
};

export type BudgetLimitEnding = 'within' | 'month-over' | 'turned-off';

/** `low`: the paying account looks too low for it. */
export type BillReason = 'low' | 'overdue';

/**
 * `bill.attention`: a bill needs the person. One alert for each date of a
 * schedule; a bill that will just be paid raises none. Schedules live in the
 * budget, so it is the app that reports this.
 */
export type BillAttentionPayload = {
  /** The budget's file. */
  budgetId: string;
  scheduleId: string;
  name: string;
  /** The day it is due (YYYY-MM-DD). */
  date: string;
  reason: BillReason;
  /** Positive; null when the schedule has none. */
  amount: Money | null;
  /** The amount is an estimate. */
  isAbout: boolean;
  /** The account it is paid from; null when the schedule names none. */
  accountName: string | null;
  /** For `low`: what the account would lack once it is paid. */
  short: Money | null;
  /** The person's own day when the app worked it out (YYYY-MM-DD). */
  asOf: string;
  /** The last reason told: overdue comes after low. */
  told: BillReason;
  /** Why a resolved alert ended. */
  ended?: BillEnding;
};

export type BillEnding = 'settled' | 'turned-off';

/**
 * `held.attention`: bank sync holds changes back that only the person can let
 * in. One alert for a budget, however many it holds. What is held depends on
 * the budget's rows, so it is the app that reports this.
 */
export type HeldAttentionPayload = {
  /** The budget's file. */
  budgetId: string;
  /** How many changes are held back now. */
  count: number;
  /** The names of the accounts they are in, where known. */
  accountNames: string[];
  /** The person's own day when the app worked it out (YYYY-MM-DD). */
  asOf: string;
  /** What was told of already: it is not told again. */
  told: string[];
  /** How many times something new was told. */
  news: number;
  /** Why a resolved alert ended. */
  ended?: HeldEnding;
};

export type HeldEnding = 'settled' | 'turned-off';

/** Every alert type and its payload. A new type is a new entry here. */
export type AlertPayloads = {
  'connection.attention': ConnectionAttentionPayload;
  'backup.attention': BackupAttentionPayload;
  'backup.key-changed': BackupKeyChangedPayload;
  'transaction.large': TransactionLargePayload;
  'balance.low': BalanceLowPayload;
  'budget.limit': BudgetLimitPayload;
  'bill.attention': BillAttentionPayload;
  'held.attention': HeldAttentionPayload;
  'channel.push_stopped': ChannelStoppedPayload;
};

/** A phone stopped receiving pushes (Bark said it is not registered). */
export type ChannelStoppedPayload = {
  channelId: string;
  /** Whose phone it is: only they see the alert and get its push. */
  userId: string;
  /** The name the person gave it ("iPhone"). */
  label: string;
};

export type AlertType = keyof AlertPayloads;

export const ALERT_TYPES: readonly AlertType[] = [
  'connection.attention',
  'backup.attention',
  'backup.key-changed',
  'transaction.large',
  'balance.low',
  'budget.limit',
  'bill.attention',
  'held.attention',
  'channel.push_stopped',
];

/** When a budget is told of: percentages of it, and null is never. */
export type BudgetLimitSettings = {
  close: number | null;
  over: number | null;
  /** The month as a whole too, not only its categories. */
  month: boolean;
  /** Categories with a `close` of their own; null is never anything. */
  categories: { categoryId: string; close: number | null }[];
};

/**
 * What the profile chose to be told (plans/alerts.md decision 6). A
 * connection that needs the person is always raised: it is how they learn
 * collecting stopped.
 */
export type ProfileAlertSettings = {
  /** `enabled` follows from the levels: off when both are never. */
  'budget.limit': { enabled: boolean } & BudgetLimitSettings;
  'bill.attention': { enabled: boolean };
  'held.attention': { enabled: boolean };
  'transaction.large': { enabled: boolean; threshold: Money };
  'balance.low': {
    enabled: boolean;
    accounts: { accountId: string; threshold: Money }[];
  };
};

/** The types a profile can turn on and off. */
export type SwitchableType = keyof ProfileAlertSettings;
export const SWITCHABLE_TYPES: readonly SwitchableType[] = [
  'budget.limit',
  'bill.attention',
  'held.attention',
  'transaction.large',
  'balance.low',
];

/** How alerts reach one person; read by the daily summary (M4.4). */
export type PersonAlertSettings = {
  /** An IANA timezone, or null until the app has sent one. */
  timezone: string | null;
  /** HH:MM, in `timezone`. */
  summaryTime: string;
  /**
   * When pushes wait (W10 M3), in `timezone`; null is none. Defaults to
   * 22:00 to 07:00.
   */
  quietHours: { start: string; end: string } | null;
  /** What a push shows: amounts and merchants (default), or generic text. */
  lockScreen: 'detailed' | 'generic';
};

export type AlertSettings = {
  profile: ProfileAlertSettings;
  person: PersonAlertSettings;
};

/** A change to the settings; what it leaves out stays as it is. */
export type AlertSettingsChange = {
  profile?: {
    'budget.limit'?: Partial<BudgetLimitSettings>;
    'bill.attention'?: { enabled: boolean };
    'held.attention'?: { enabled: boolean };
    'transaction.large'?: Partial<ProfileAlertSettings['transaction.large']>;
    'balance.low'?: Partial<ProfileAlertSettings['balance.low']>;
  };
  person?: Partial<PersonAlertSettings>;
};

/**
 * Condition types are open while their source reports them (a
 * `SourceReport`). Event types happen once (an `EventReport`).
 */
export const EVENT_TYPES: readonly AlertType[] = [
  'transaction.large',
  'backup.key-changed',
];

/** What a source says should be open. */
export type AlertDraft<T extends AlertType = AlertType> = {
  type: T;
  /** Identifiers only, never amounts or names: unique per profile and type. */
  dedupeKey: string;
  severity: AlertSeverity;
  /**
   * What the person is being told, in a few machine words (a state and an
   * action). When it changes on an open alert, the alert counts as new
   * again: unread, and back from dismissed.
   */
  variant: string;
  payload: AlertPayloads[T];
  /**
   * The person knows this already: it shows in the inbox, but does not count
   * as new and is not pushed.
   */
  isTold?: boolean;
};

/**
 * One source's complete view of one alert type for a profile.
 * - `subjects`: every key the source watches (each connection), whatever
 *   its condition. An alert whose subject is gone is deleted.
 * - `raised`: what should be open now.
 * - `unknown`: keys the source cannot judge yet (a refresh is running or
 *   retrying); their open alerts stay as they are.
 * - `ended`: open alerts that end now for a reason the person should see
 *   (an account no longer watched): each resolves with this payload.
 * - `marked`: subjects seen for the first time, as for an `EventReport`.
 * Every other open alert of the type is resolved: the condition ended.
 */
export type SourceReport<T extends AlertType = AlertType> = {
  type: T;
  subjects: string[];
  raised: AlertDraft<T>[];
  unknown: string[];
  ended?: AlertDraft<T>[];
  marked?: string[];
};

/**
 * One source's view of one event type for a profile. An event is raised
 * once: a key that exists, open or resolved, is never raised again.
 * - `current`: events that hold now. New keys open; an open one takes the
 *   new payload (a pending charge that posted) without counting as new.
 * - `ended`: keys whose fact went away (the charge was removed, or turned
 *   out to be a transfer); an open alert resolves.
 * - `gone`: keys with nothing left to show (the transaction no longer
 *   exists); the alert is deleted.
 * - `marked`: subjects (connections) the source saw ready for the first
 *   time. Their mark is set to this evaluation's time; only what arrives
 *   after it can raise.
 * - `unmarked`: subjects that went away; their marks are deleted.
 */
export type EventReport<T extends AlertType = AlertType> = {
  kind: 'event';
  type: T;
  current: AlertDraft<T>[];
  ended: string[];
  gone: string[];
  marked: string[];
  unmarked: string[];
};

/** How long an event alert stays open unless its fact ends sooner. */
export const EVENT_OPEN_MS = 7 * 86_400_000;

/** An alert as one member of its profile sees it. */
export type AlertView = {
  id: string;
  type: AlertType;
  severity: AlertSeverity;
  state: AlertState;
  payload: AlertPayloads[AlertType];
  /** When this occurrence opened (a reopened alert starts again). */
  openedAt: string;
  /** When the source last reported it. */
  lastSeenAt: string;
  /** When it opened or what it says last changed. */
  changedAt: string;
  resolvedAt: string | null;
  /** Read or dismissed since it last changed, by this person. */
  isRead: boolean;
  isDismissed: boolean;
};

export type AlertList = {
  alerts: AlertView[];
  /** Open, not dismissed, and not read by this person. */
  unread: number;
};

/** A surfaced alert's change, as delivery queues it. */
export type AlertOccurrence = {
  id: string;
  changedAt: number;
  type: AlertType;
  /** Plain for `channel.push_stopped` (`channel:<id>`); a digest for others. */
  dedupeKey: string;
};

/** What applying a report changed; delivery (W10.2) notifies these. */
export type ApplyResult = {
  /** Alerts deleted because their subject is gone. */
  removed: string[];
  /** Opened, reopened, or changed what they say. */
  surfaced: string[];
  resolved: string[];
};
