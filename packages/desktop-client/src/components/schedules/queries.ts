import { send } from '@actual-app/core/platform/client/connection';
import { q } from '@actual-app/core/shared/query';
import type { ScheduleTransaction } from '@actual-app/core/shared/schedule-month';
import { queryOptions } from '@tanstack/react-query';

import { aqlQuery } from '#queries/aqlQuery';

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

export const linkedTransactionQueries = {
  all: () => ['schedules', 'linked-transactions'] as const,
  /** Every transaction linked to a schedule, from a day on. */
  since: (start: string) =>
    queryOptions({
      queryKey: [...linkedTransactionQueries.all(), start],
      queryFn: async (): Promise<ScheduleTransaction[]> => {
        const { data } = await aqlQuery(
          q('transactions')
            .filter({ schedule: { $ne: null }, date: { $gte: start } })
            .options({ splits: 'none' })
            .select(['id', 'schedule', 'account', 'date', 'amount']),
        );
        return data;
      },
      // `sync-events.ts` invalidates this when the budget's data changes.
      staleTime: Infinity,
    }),
};
