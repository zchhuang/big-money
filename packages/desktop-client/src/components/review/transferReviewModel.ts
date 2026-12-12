import type { TransferReviewItem } from '@actual-app/core/server/financial-sync/transfers';
import * as monthUtils from '@actual-app/core/shared/months';

/** Automatic links stay in view this long, so a wrong one can be undone. */
export const RECENT_LINK_DAYS = 30;

/** Whether the row waits for the user (the one place it uses Bullion). */
export function needsDecision(item: TransferReviewItem) {
  const { state } = item;
  return (
    state.kind === 'proposed' ||
    state.kind === 'same-account' ||
    (state.kind === 'held' && state.reason === 'categorized')
  );
}

function rank(item: TransferReviewItem) {
  if (needsDecision(item)) return 0;
  return item.state.kind === 'held' ? 1 : 2;
}

/**
 * The transfers the review queue shows, in order: those waiting for the user,
 * then links the budget holds back, then recent automatic links; newest
 * first within each.
 */
export function visibleTransfers(
  items: readonly TransferReviewItem[],
  today: string,
): TransferReviewItem[] {
  const oldest = monthUtils.subDays(today, RECENT_LINK_DAYS);
  // From when the budget linked it: a history load brings links of rows
  // years old. Before the link is reported, the bank date stands in.
  function linkedOn(item: TransferReviewItem) {
    return item.entry.linkedAt?.slice(0, 10) ?? item.in.date;
  }
  return items
    .filter(item => item.state.kind !== 'linked' || linkedOn(item) >= oldest)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.in.date < b.in.date ? 1 : a.in.date > b.in.date ? -1 : 0) ||
        (a.entry.matchId < b.entry.matchId ? -1 : 1),
    );
}
