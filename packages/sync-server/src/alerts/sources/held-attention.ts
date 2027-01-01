// `held.attention`: bank sync holds changes back that wait for the person
// (W10.4, docs/big-money/ALERTS.md). The app works out which, because it
// depends on the budget's rows; here is decided what that makes of the alert:
// what is new, what the person knows already, and when it ended. Pure.
import type {
  AlertDraft,
  AlertState,
  HeldAttentionPayload,
  SourceReport,
} from '#alerts/models';

export type HeldFound = {
  /** What is told once: a transaction, or an account that is closed. */
  topic: string;
  accountName: string | null;
  /** How many changes it stands for. */
  count: number;
};

/** More than is ever held at once; the oldest are let go of first. */
const TOLD_KEPT = 1000;

type KnownAlert = {
  key: string;
  state: AlertState;
  payload: HeldAttentionPayload;
};

export type HeldFacts = {
  budgetId: string;
  /** The person's own day. */
  today: string;
  /** Everything that waits for the person now. */
  held: readonly HeldFound[];
  /** Every `held.attention` alert of the profile, open or resolved. */
  known: readonly KnownAlert[];
  /** The keys the profile's alerts of this type are stored under. */
  keyOf: (key: string) => string;
  /** The budgets that were reported before. */
  seen: ReadonlySet<string>;
};

function draft(
  key: string,
  payload: HeldAttentionPayload,
  isTold: boolean,
): AlertDraft<'held.attention'> {
  return {
    type: 'held.attention',
    dedupeKey: key,
    severity: 'warning',
    // Something new makes the alert new again; fewer of them does not.
    variant: `held-${payload.news}`,
    payload,
    isTold,
  };
}

/**
 * One budget's report as its alert. Each topic is told once, whatever comes
 * and goes. Null for a report of a day before one already reported: a device
 * whose clock or time zone is behind.
 */
export function heldAttention({
  budgetId,
  today,
  held,
  known,
  keyOf,
  seen,
}: HeldFacts): SourceReport<'held.attention'> | null {
  const key = keyOf(budgetId);
  const own = known.find(alert => alert.key === key);
  if (own && own.payload.asOf > today) return null;

  const budget = keyOf(`budget:${budgetId}`);
  // What a budget that is new here holds already is shown, but is not news.
  const isFirst = !seen.has(budget);
  const told = own?.payload.told ?? [];
  const now = new Set(held.map(({ topic }) => topic));
  const isNews = !isFirst && [...now].some(topic => !told.includes(topic));
  const payload = {
    budgetId,
    count: held.reduce((sum, { count }) => sum + count, 0),
    accountNames: [
      ...new Set(held.flatMap(({ accountName }) => accountName ?? [])),
    ],
    asOf: today,
    told: [...told.filter(topic => !now.has(topic)), ...now].slice(-TOLD_KEPT),
    news: (own?.payload.news ?? 0) + (isNews ? 1 : 0),
  };
  return {
    type: 'held.attention',
    // Kept until the inbox lets go of them: they say what was told.
    subjects: known.map(alert => alert.key),
    raised: held.length > 0 ? [draft(key, payload, !isNews)] : [],
    unknown: known
      .filter(alert => alert.state === 'open' && alert.key !== key)
      .map(alert => alert.key),
    ended:
      held.length === 0 && own?.state === 'open'
        ? [draft(key, { ...own.payload, asOf: today, ended: 'settled' }, true)]
        : [],
    marked: isFirst ? [budget] : [],
  };
}
