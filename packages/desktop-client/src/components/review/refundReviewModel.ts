import type { RefundReviewItem } from '@actual-app/core/server/financial-sync/refunds';
import * as monthUtils from '@actual-app/core/shared/months';

/** Automatic matches stay in view this long, so a wrong one can be undone. */
export const RECENT_MATCH_DAYS = 30;

/** Whether the row waits for the user (the one place it uses Bullion). */
export function needsDecision(item: RefundReviewItem) {
  const { state } = item;
  return (
    state.kind === 'proposed' ||
    (state.kind === 'held' && state.reason === 'categorized')
  );
}

function rank(item: RefundReviewItem) {
  if (needsDecision(item)) return 0;
  return item.state.kind === 'held' ? 1 : 2;
}

/**
 * The matches the review queue shows, in order: those waiting for the user,
 * then those the budget holds back, then recent automatic ones; newest
 * first within each.
 */
export function visibleRefunds(
  items: readonly RefundReviewItem[],
  today: string,
): RefundReviewItem[] {
  const oldest = monthUtils.subDays(today, RECENT_MATCH_DAYS);
  // From when the budget applied it: a history load brings matches of rows
  // years old. Before it is reported, the bank date stands in.
  function appliedOn(item: RefundReviewItem) {
    return item.entry.appliedAt?.slice(0, 10) ?? item.inflow.date;
  }
  return items
    .filter(item => item.state.kind !== 'applied' || appliedOn(item) >= oldest)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.inflow.date < b.inflow.date
          ? 1
          : a.inflow.date > b.inflow.date
            ? -1
            : 0) ||
        (a.entry.matchId < b.entry.matchId ? -1 : 1),
    );
}
