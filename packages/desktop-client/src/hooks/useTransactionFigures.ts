import { useEffect } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import type { DayFigures } from '@actual-app/core/server/transactions/figures';
import type { Query } from '@actual-app/core/shared/query';
import { useQuery, useQueryClient } from '@tanstack/react-query';

/** Asked again whenever a transaction changes, with what starts like it. */
export const TRANSACTION_FIGURES_KEY = ['transaction-figures'];

/**
 * What every transaction a query matches moved, per day, newest first.
 * Undefined until it is known. It keeps up with edits and with a sync.
 */
export function useTransactionFigures(
  query: Query | null,
): DayFigures[] | undefined {
  const queryClient = useQueryClient();
  const filterExpressions = query?.serialize().filterExpressions ?? [];

  const { data } = useQuery({
    queryKey: [...TRANSACTION_FIGURES_KEY, filterExpressions],
    queryFn: () =>
      send('transactions-figures', { query: { filterExpressions } }),
    enabled: query !== null,
  });

  useEffect(
    () =>
      listen('sync-event', event => {
        if (event.type === 'applied') {
          void queryClient.invalidateQueries({
            queryKey: TRANSACTION_FIGURES_KEY,
          });
        }
      }),
    [queryClient],
  );
  return data;
}
