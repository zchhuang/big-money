// `budget.limit`: spending is close to a budget, or over it (W10,
// docs/big-money/ALERTS.md). The app works out which budgets are, because only
// it can read the budget; here is decided what that makes of the alerts: what
// is new, what the person knows already, and what ended. Pure.
import type {
  AlertDraft,
  AlertState,
  BudgetLevel,
  BudgetLimitPayload,
  SourceReport,
} from '#alerts/models';
import type { Money } from '#financial/models';

export type BudgetCrossing = {
  categoryId: string | null;
  name: string | null;
  level: BudgetLevel;
  spent: Money;
  limit: Money;
  due: Money;
};

type KnownAlert = {
  key: string;
  state: AlertState;
  payload: BudgetLimitPayload;
};

export type BudgetFacts = {
  budgetId: string;
  /** The person's own day. */
  today: string;
  /** Every budget that is close or over now. */
  crossings: readonly BudgetCrossing[];
  /** Every `budget.limit` alert of the profile, open or resolved. */
  known: readonly KnownAlert[];
  /** The keys the profile's alerts of this type are stored under. */
  keyOf: (key: string) => string;
  /** The budgets that were reported before. */
  seen: ReadonlySet<string>;
};

const SEVERITY = { close: 'info', over: 'warning' } as const;
const DAY_MS = 86_400_000;

function draft(
  key: string,
  payload: BudgetLimitPayload,
  isTold: boolean,
): AlertDraft<'budget.limit'> {
  return {
    type: 'budget.limit',
    dedupeKey: key,
    severity: SEVERITY[payload.level],
    variant: payload.level,
    payload,
    isTold,
  };
}

/**
 * One budget's report as the profile's alerts. Each category and month is one
 * alert, told once when it gets close and once when it goes over, however
 * often it comes back down in between. Null for a report of a month before one
 * already reported: a device whose clock or time zone is behind.
 */
export function budgetLimits({
  budgetId,
  today,
  crossings,
  known,
  keyOf,
  seen,
}: BudgetFacts): SourceReport<'budget.limit'> | null {
  const month = today.slice(0, 7);
  const own = known.filter(({ payload }) => payload.budgetId === budgetId);
  if (own.some(({ payload }) => payload.month > month)) return null;

  const budget = keyOf(`budget:${budgetId}`);
  // A budget that is new here can be over in many places already. The inbox
  // shows them; none of it is news.
  const isFirst = !seen.has(budget);
  const byKey = new Map(own.map(alert => [alert.key, alert]));
  const raised = crossings.map(
    ({ categoryId, name, level, spent, limit, due }) => {
      const key = keyOf(
        `${budgetId}:${month}:${categoryId === null ? 'month' : `category:${categoryId}`}`,
      );
      const told = byKey.get(key)?.payload.told;
      return draft(
        key,
        {
          budgetId,
          month,
          categoryId,
          categoryName: name,
          level,
          spent,
          limit,
          due,
          asOf: today,
          told: told === 'over' ? 'over' : level,
        },
        isFirst || told === 'over' || told === level,
      );
    },
  );
  const now = new Set(raised.map(({ dedupeKey }) => dedupeKey));
  return {
    type: 'budget.limit',
    // Kept until the inbox lets go of them: they say what was told.
    subjects: known.map(({ key }) => key),
    raised,
    unknown: known
      .filter(
        ({ state, payload }) =>
          state === 'open' && payload.budgetId !== budgetId,
      )
      .map(({ key }) => key),
    ended: own
      .filter(({ key, state }) => state === 'open' && !now.has(key))
      .map(({ key, payload }) =>
        draft(
          key,
          {
            ...payload,
            ended: payload.month < month ? 'month-over' : 'within',
          },
          true,
        ),
      ),
    marked: isFirst ? [budget] : [],
  };
}

/**
 * Ends the alerts of months that are over everywhere, for when no app opens
 * the budget in the new one. The rest stays as it is. Null with none to end.
 */
export function endedBudgetMonths(
  known: readonly KnownAlert[],
  now: number,
): SourceReport<'budget.limit'> | null {
  // The last time zone to leave a month is 12 hours behind.
  const month = new Date(now - DAY_MS).toISOString().slice(0, 7);
  const open = known.filter(({ state }) => state === 'open');
  const over = open.filter(({ payload }) => payload.month < month);
  if (over.length === 0) return null;
  return {
    type: 'budget.limit',
    subjects: known.map(({ key }) => key),
    raised: [],
    unknown: open
      .filter(({ payload }) => payload.month >= month)
      .map(({ key }) => key),
    ended: over.map(({ key, payload }) =>
      draft(key, { ...payload, ended: 'month-over' }, true),
    ),
  };
}
