import { useEffect, useState } from 'react';

import type { Query } from '@actual-app/core/shared/query';
import type { RuleConditionEntity } from '@actual-app/core/types/models';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { checkFilter } from '#components/accounts/filters/checks';
import { conditionsFilter } from '#components/accounts/filters/conditionsFilter';
import type { PageFilters } from '#components/accounts/filters/FilterBar';
import { withoutValuations } from '#components/accounts/filters/valuations';
import { useDateFormat } from '#hooks/useDateFormat';
import * as queries from '#queries';

const SEARCH_AFTER_MS = 150;

type UseAccountQueryProps = {
  accountId: queries.AccountView | undefined;
  filters: PageFilters;
  hidesReconciled: boolean;
  suggestedIds: readonly string[];
  owedIds: readonly string[];
};

/** The transactions that an account page's filters leave. */
export function useAccountQuery({
  accountId,
  filters,
  hidesReconciled,
  suggestedIds,
  owedIds,
}: UseAccountQueryProps) {
  const { filterConditions, filterConditionsOp, check, search } = filters;
  const dateFormat = useDateFormat() || 'MM/dd/yyyy';

  const [searched, setSearched] = useState(search);
  useEffect(() => {
    const timer = setTimeout(
      () => setSearched(search),
      search === '' ? 0 : SEARCH_AFTER_MS,
    );
    return () => clearTimeout(timer);
  }, [search]);

  const { data: filter } = useQuery({
    queryKey: ['conditions-filter', filterConditions, filterConditionsOp],
    queryFn: () => conditionsFilter(filterConditions, filterConditionsOp),
    placeholderData: keepPreviousData,
  });

  const all = queries.transactions(accountId);
  const loadable = hidesReconciled
    ? all.filter({ reconciled: { $eq: false } })
    : all;
  const base = withoutValuations(loadable, filterConditions);

  function narrow(query: Query) {
    return searched === ''
      ? query
      : queries.transactionsSearch(query, searched, dateFormat);
  }
  function narrowByCheck(query: Query) {
    return check
      ? query.filter(checkFilter(check, suggestedIds, owedIds))
      : query;
  }

  const isReady = filterConditions.length === 0 || filter !== undefined;
  const unchecked = isReady
    ? narrow(filterConditions.length > 0 && filter ? base.filter(filter) : base)
    : null;

  return {
    /** Null until the filters are understood. */
    query: unchecked && narrowByCheck(unchecked),
    /**
     * With the market value changes that the page does not list, which running
     * balances need. For a page that is not narrowed.
     */
    balancesQuery: loadable,
    uncheckedQuery: unchecked,
    isNarrowed:
      filterConditions.length > 0 || check !== null || searched !== '',
    getQueryWithout: async (condition?: RuleConditionEntity) => {
      const others = await conditionsFilter(
        filterConditions.filter(other => other !== condition),
        filterConditionsOp,
      );
      return narrowByCheck(narrow(others ? base.filter(others) : base));
    },
  };
}
