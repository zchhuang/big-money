import { useMemo } from 'react';

import { outstandingIds } from '@actual-app/core/shared/money-owed';
import type { MoneyOwedEntity } from '@actual-app/core/types/models';
import { useQuery } from '@tanstack/react-query';

import { moneyOwedQueries } from './queries';

const NONE: MoneyOwedEntity[] = [];

/** Every transaction marked as owed back, by transaction id. */
export function useMoneyOwed(): {
  records: readonly MoneyOwedEntity[];
  byId: ReadonlyMap<string, MoneyOwedEntity>;
  /** The transactions with money still owed on them. */
  outstanding: string[];
} {
  const { data: records = NONE } = useQuery(moneyOwedQueries.records());
  return useMemo(
    () => ({
      records,
      byId: new Map(records.map(record => [record.id, record])),
      outstanding: outstandingIds(records),
    }),
    [records],
  );
}
