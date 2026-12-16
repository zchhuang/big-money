import { useState } from 'react';
import { useLocation } from 'react-router';

import type {
  RuleConditionEntity,
  TransactionFilterEntity,
} from '@actual-app/core/types/models';
import { isEqual } from 'es-toolkit/compat';

import { isTransactionFilterEntity } from '#components/accounts/filters/conditionsFilter';
import type { ConditionEntity } from '#components/accounts/filters/conditionsFilter';
import type { PageFilters } from '#components/accounts/filters/FilterBar';
import type { SavedFilter } from '#components/filters/SavedFilterMenuButton';
import { useNavigate } from '#hooks/useNavigate';

const NONE: PageFilters = {
  filterConditions: [],
  filterConditionsOp: 'and',
  check: null,
  search: '',
};

/**
 * What the Transactions tab is filtered by, as on the desktop's account page.
 * It starts with what the link to the page brought along.
 */
export function useAccountFilters(savedFilters: TransactionFilterEntity[]) {
  const navigate = useNavigate();
  const location = useLocation();
  const [filters, setFilters] = useState<PageFilters>(() => {
    const { filterConditions, filterConditionsOp, check, search } =
      location.state ?? {};
    return {
      filterConditions: filterConditions ?? NONE.filterConditions,
      filterConditionsOp: filterConditionsOp ?? NONE.filterConditionsOp,
      check: check ?? NONE.check,
      search: search ?? NONE.search,
    };
  });
  const [filterId, setFilterId] = useState<SavedFilter>();
  const { filterConditions } = filters;

  function change(next: Partial<PageFilters>) {
    setFilters(current => ({ ...current, ...next }));
  }
  function changeConditions(next: RuleConditionEntity[]) {
    if (next.length === 0) {
      change({ filterConditions: next, filterConditionsOp: 'and' });
      setFilterId(undefined);
    } else {
      change({ filterConditions: next });
      setFilterId(current => current && { ...current, status: 'changed' });
    }
  }
  function openSaved(saved: Pick<SavedFilter, 'conditions' | 'conditionsOp'>) {
    change({
      filterConditions: saved.conditions ?? [],
      filterConditionsOp: saved.conditionsOp ?? 'and',
    });
  }

  return {
    filters,
    filterId,
    isFiltered: !isEqual(filters, NONE),
    onSearch: (search: string) => change({ search }),
    onCheck: (check: PageFilters['check']) => change({ check }),
    onApplyFilter: (filter: ConditionEntity) => {
      if (isTransactionFilterEntity(filter)) {
        openSaved(filter);
        setFilterId({ ...filter, status: 'saved' });
        return;
      }
      const condition = filter as RuleConditionEntity;
      if (filterConditions.some(other => isEqual(other, condition))) return;
      changeConditions([
        ...filterConditions.filter(
          ({ customName }) =>
            !customName || customName !== condition.customName,
        ),
        condition,
      ]);
    },
    onUpdateFilter: (from: RuleConditionEntity, to: RuleConditionEntity) =>
      changeConditions(
        filterConditions.map(condition =>
          condition === from ? to : condition,
        ),
      ),
    onDeleteFilter: (filter: RuleConditionEntity) =>
      changeConditions(
        filterConditions.filter(condition => condition !== filter),
      ),
    onConditionsOpChange: (filterConditionsOp: 'and' | 'or') => {
      change({ filterConditionsOp });
      setFilterId(current => current && { ...current, status: 'changed' });
    },
    onReloadSavedFilter: (saved: SavedFilter, item?: string) => {
      if (item === 'reload') {
        const stored = savedFilters.find(({ id }) => id === filterId?.id);
        if (stored) openSaved(stored);
      } else if (saved.status) {
        openSaved(saved);
      }
      setFilterId(current => ({ ...current, ...saved }));
    },
    onClearFilters: () => changeConditions([]),
    onClearAll: () => {
      setFilters(NONE);
      setFilterId(undefined);
    },
    /** Before another page opens: Back then finds the filters as they are. */
    keepForBack: () => {
      const { previousLocation: _, ...state } = location.state ?? {};
      if (isEqual({ ...state, ...filters }, { ...NONE, ...state })) return;
      void navigate(location.pathname + location.search, {
        replace: true,
        state: { ...state, ...filters },
      });
    },
  };
}
