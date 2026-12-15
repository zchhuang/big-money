import { send } from '@actual-app/core/platform/client/connection';
import { queryOptions } from '@tanstack/react-query';

export const scheduleSuggestionQueries = {
  /** Recurring activity found in the background and not yet decided on. */
  pending: () =>
    queryOptions({
      queryKey: ['schedules', 'suggestions'],
      queryFn: () => send('schedule/suggestions'),
      // `sync-events.ts` invalidates this when a scan or a decision lands.
      staleTime: Infinity,
    }),
};
