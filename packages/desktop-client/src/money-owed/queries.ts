import { send } from '@actual-app/core/platform/client/connection';
import type {
  MoneyOwedEntity,
  MoneyOwedItem,
} from '@actual-app/core/types/models';
import { queryOptions } from '@tanstack/react-query';

export const moneyOwedQueries = {
  all: () => ['money-owed'],
  records: () =>
    queryOptions<MoneyOwedEntity[]>({
      queryKey: [...moneyOwedQueries.all(), 'records'],
      queryFn: () => send('money-owed-get'),
      // Invalidated when money owed or transactions change
      staleTime: Infinity,
    }),
  items: () =>
    queryOptions<MoneyOwedItem[]>({
      queryKey: [...moneyOwedQueries.all(), 'items'],
      queryFn: () => send('money-owed-list'),
      staleTime: Infinity,
    }),
};
