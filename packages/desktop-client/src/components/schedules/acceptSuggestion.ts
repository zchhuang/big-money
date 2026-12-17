import { send } from '@actual-app/core/platform/client/connection';
import { q } from '@actual-app/core/shared/query';
import type {
  DiscoverScheduleEntity,
  TransactionEntity,
} from '@actual-app/core/types/models';

import { aqlQuery } from '#queries/aqlQuery';

/**
 * Makes a schedule of a suggestion and links the payments it was found in.
 * `createdIds` remembers the schedules made, so trying again after a failure
 * links the payments without making a second one.
 */
export async function acceptSuggestion(
  suggestion: DiscoverScheduleEntity,
  createdIds: Map<string, string>,
  /** A name for it, when it is not to go by its payee's. */
  name?: string,
) {
  let scheduleId = createdIds.get(suggestion.id);
  if (!scheduleId) {
    scheduleId = await send('schedule/create', {
      conditions: suggestion._conditions,
      schedule: name ? { name } : {},
    });
    createdIds.set(suggestion.id, scheduleId);
  }

  const { filters } = await send('make-filters-from-conditions', {
    conditions: suggestion._conditions,
  });
  if (filters.length === 0) {
    return;
  }
  const { data }: { data: Array<Pick<TransactionEntity, 'id'>> } =
    await aqlQuery(q('transactions').filter({ $and: filters }).select('id'));
  await send('transactions-batch-update', {
    updated: data.map(({ id }) => ({ id, schedule: scheduleId })),
  });
}
