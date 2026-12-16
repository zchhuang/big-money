import { send } from '@actual-app/core/platform/client/connection';
import { q } from '@actual-app/core/shared/query';
import type { ScheduleTransaction } from '@actual-app/core/shared/schedule-month';
import { getLinkedTransactionsQuery } from '@actual-app/core/shared/schedules';
import type { ScheduleEntity } from '@actual-app/core/types/models';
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

export const overdueQueries = {
  all: () => ['schedules', 'overdue'],
  /**
   * The schedules that can have something overdue, and their payments. Nothing
   * before the date the app waits on is overdue, so that date has passed. These
   * are few: the navigation is on every page and cannot read every payment.
   */
  candidates: (today: string) =>
    queryOptions({
      queryKey: [...overdueQueries.all(), today],
      queryFn: () => readOverdueCandidates(today),
      // `sync-events.ts` invalidates this when anything it reads changes.
      staleTime: Infinity,
      // It only asks this device, so it works offline too.
      networkMode: 'always',
    }),
};

export type OverdueCandidates = {
  schedules: ScheduleEntity[];
  transactions: ScheduleTransaction[];
};

async function readOverdueCandidates(
  today: string,
): Promise<OverdueCandidates> {
  const { data: schedules }: { data: ScheduleEntity[] } = await aqlQuery(
    q('schedules')
      .filter({ completed: false, next_date: { $lt: today } })
      .select('*'),
  );
  if (schedules.length === 0) return { schedules, transactions: [] };
  const { data: transactions }: { data: ScheduleTransaction[] } =
    await aqlQuery(
      getLinkedTransactionsQuery().filter({
        schedule: { $oneof: schedules.map(({ id }) => id) },
      }),
    );
  return { schedules, transactions };
}
