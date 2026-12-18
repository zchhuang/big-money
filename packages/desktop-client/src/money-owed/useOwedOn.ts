import type { MoneyOwedEntity } from '@actual-app/core/types/models';
import { useQuery } from '@tanstack/react-query';

import { moneyOwedQueries } from './queries';

/** What is owed back on one transaction, if it is marked. */
export function useOwedOn(id: string | undefined): MoneyOwedEntity | undefined {
  const { data } = useQuery({
    ...moneyOwedQueries.records(),
    select: records => records.find(record => record.id === id),
    enabled: id !== undefined,
  });
  return data;
}
