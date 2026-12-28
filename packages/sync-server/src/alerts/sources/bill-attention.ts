// `bill.attention`: a bill needs the person (W10.4, docs/big-money/ALERTS.md).
// The app works out which do, because only it can read the schedules; here is
// decided what that makes of the alerts: what is new, what the person knows
// already, and what ended. Pure.
import type {
  AlertDraft,
  AlertState,
  BillAttentionPayload,
  SourceReport,
} from '#alerts/models';

/** One date of a schedule. */
export type BillDate = Pick<BillAttentionPayload, 'scheduleId' | 'date'>;

export type BillFound = BillDate &
  Pick<
    BillAttentionPayload,
    'name' | 'reason' | 'amount' | 'isAbout' | 'accountName' | 'short'
  >;

type KnownAlert = {
  key: string;
  state: AlertState;
  payload: BillAttentionPayload;
};

export type BillFacts = {
  budgetId: string;
  /** The person's own day. */
  today: string;
  /** Every bill that needs the person now. */
  bills: readonly BillFound[];
  /** Bills the app can say nothing of now: the bank's data is behind. */
  unchecked: readonly BillDate[];
  /** Every `bill.attention` alert of the profile, open or resolved. */
  known: readonly KnownAlert[];
  /** The keys the profile's alerts of this type are stored under. */
  keyOf: (key: string) => string;
  /** The budgets that were reported before. */
  seen: ReadonlySet<string>;
};

function draft(
  key: string,
  payload: BillAttentionPayload,
  isTold: boolean,
): AlertDraft<'bill.attention'> {
  return {
    type: 'bill.attention',
    dedupeKey: key,
    severity: 'warning',
    variant: payload.reason,
    payload,
    isTold,
  };
}

/**
 * One budget's report as the profile's alerts. Each date of a schedule is one
 * alert, told once when the account looks too low for it and once when it is
 * overdue, whatever comes and goes in between. Null for a report of a day
 * before one already reported: a device whose clock or time zone is behind.
 */
export function billAttention({
  budgetId,
  today,
  bills,
  unchecked,
  known,
  keyOf,
  seen,
}: BillFacts): SourceReport<'bill.attention'> | null {
  const own = known.filter(({ payload }) => payload.budgetId === budgetId);
  if (own.some(({ payload }) => payload.asOf > today)) return null;

  const budget = keyOf(`budget:${budgetId}`);
  // A budget that is new here can have bills nobody linked a payment to for
  // months. The inbox shows them; none of it is news.
  const isFirst = !seen.has(budget);
  const byKey = new Map(own.map(alert => [alert.key, alert]));
  const keyOfBill = ({ scheduleId, date }: BillDate) =>
    keyOf(`${budgetId}:${scheduleId}:${date}`);
  const raised = bills.map(bill => {
    const key = keyOfBill(bill);
    const told = byKey.get(key)?.payload.told;
    return draft(
      key,
      {
        ...bill,
        budgetId,
        asOf: today,
        told: told === 'overdue' ? told : bill.reason,
      },
      isFirst || told === 'overdue' || told === bill.reason,
    );
  });
  const held = new Set(unchecked.map(keyOfBill));
  const now = new Set(raised.map(({ dedupeKey }) => dedupeKey));
  const open = known.filter(({ state }) => state === 'open');
  return {
    type: 'bill.attention',
    // Kept until the inbox lets go of them: they say what was told.
    subjects: known.map(({ key }) => key),
    raised,
    unknown: open
      .filter(
        ({ key, payload }) => payload.budgetId !== budgetId || held.has(key),
      )
      .map(({ key }) => key),
    ended: open
      .filter(
        ({ key, payload }) =>
          payload.budgetId === budgetId && !held.has(key) && !now.has(key),
      )
      .map(({ key, payload }) =>
        draft(key, { ...payload, ended: 'settled' }, true),
      ),
    marked: isFirst ? [budget] : [],
  };
}
