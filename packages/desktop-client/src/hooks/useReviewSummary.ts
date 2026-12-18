import { useEffect } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import type { ReviewQueueItem } from '@actual-app/core/server/categorization/app';
import { useQuery, useQueryClient } from '@tanstack/react-query';

/** Read again after a change that Review lists or no longer lists. */
export const REVIEW_SUMMARY_KEY = ['review-summary'];
const KEY = REVIEW_SUMMARY_KEY;
const READ_AFTER_MS = 300;

export type ReviewSummary = {
  /** How many transactions Review lists, by account. */
  countByAccount: Record<string, number>;
  /** The category suggested for a transaction, by the transaction's ID. */
  suggestions: Record<string, string>;
};

export function summarizeReview(
  items: readonly Pick<
    ReviewQueueItem,
    'id' | 'account' | 'state' | 'suggestion'
  >[],
): ReviewSummary {
  const countByAccount: Record<string, number> = {};
  const suggestions: Record<string, string> = {};
  for (const { id, account, state, suggestion } of items) {
    countByAccount[account] = (countByAccount[account] ?? 0) + 1;
    if (state === 'suggested' && suggestion) {
      suggestions[id] = suggestion.category;
    }
  }
  return { countByAccount, suggestions };
}

/** What waits in Review. Undefined until known, and when it cannot be read. */
export function useReviewSummary(): ReviewSummary | undefined {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: KEY,
    queryFn: async ({ signal }) => {
      // Reading Review takes the database a while in a large budget, so the
      // page's own rows go first, and changes in a row are read once.
      await new Promise(resolve => setTimeout(resolve, READ_AFTER_MS));
      signal.throwIfAborted();
      return summarizeReview((await send('categorization-queue')).items);
    },
    retry: false,
  });

  useEffect(() => {
    const reread = () => void queryClient.invalidateQueries({ queryKey: KEY });
    const unlistens = [
      listen('sync-event', event => {
        if (event.type === 'applied') reread();
      }),
      // Undo and redo bring transactions back into Review, or take them out.
      listen('undo-event', reread),
    ];
    return () => unlistens.forEach(unlisten => unlisten());
  }, [queryClient]);
  return data;
}
