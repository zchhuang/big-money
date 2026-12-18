import type { Query } from '@actual-app/core/shared/query';
import { useQuery } from '@tanstack/react-query';

import { TRANSACTION_FIGURES_KEY } from '#hooks/useTransactionFigures';
import { aqlQuery } from '#queries/aqlQuery';

import { checkFilter, rowsOf } from './checks';
import type { Check } from './checks';

/**
 * How many of a page's transactions each check would leave, whichever is on.
 * Kept up to date with the page's totals.
 */
export function useCheckCounts(
  query: Query | null,
  suggestedIds: readonly string[],
  owedIds: readonly string[],
): Record<Check, number> | undefined {
  const filterExpressions = query?.serialize().filterExpressions;
  const { data } = useQuery({
    queryKey: [
      ...TRANSACTION_FIGURES_KEY,
      'checks',
      filterExpressions,
      suggestedIds,
      owedIds,
    ],
    enabled: query !== null,
    // The old numbers stay until the new ones are known.
    placeholderData: previous => previous,
    queryFn: async () => {
      if (!query) throw new Error('No transactions to count');
      const count = async (check: Check) => {
        const { data } = await aqlQuery(
          rowsOf(query)
            .filter(checkFilter(check, suggestedIds, owedIds))
            .calculate({ $count: '$id' }),
        );
        return Number(data);
      };
      const [category, review, owed] = await Promise.all([
        count('category'),
        count('review'),
        count('owed'),
      ]);
      return { category, review, owed };
    },
  });
  return data;
}
