import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';

import type { RuleConditionEntity } from '@actual-app/core/types/models';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useAccountFilters } from './useAccountFilters';

const food = {
  field: 'category',
  op: 'is',
  value: 'food',
} satisfies RuleConditionEntity;

function open(state?: unknown) {
  return renderHook(
    () => ({ ...useAccountFilters([]), location: useLocation() }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[{ pathname: '/accounts/all', state }]}>
          {children}
        </MemoryRouter>
      ),
    },
  ).result;
}

describe('useAccountFilters', () => {
  it('starts with what the link brought', () => {
    const result = open({ filterConditions: [food], check: 'needsCategory' });

    expect(result.current.filters).toEqual({
      filterConditions: [food],
      filterConditionsOp: 'and',
      check: 'needsCategory',
      search: '',
    });
    expect(result.current.isFiltered).toBe(true);
  });

  it('adds a filter once, and clears everything at once', () => {
    const result = open();
    expect(result.current.isFiltered).toBe(false);

    act(() => result.current.onApplyFilter(food));
    act(() => result.current.onApplyFilter({ ...food }));
    act(() => result.current.onSearch('kroger'));
    expect(result.current.filters.filterConditions).toEqual([food]);

    act(() => result.current.onClearAll());
    expect(result.current.isFiltered).toBe(false);
  });

  it('leaves the filters in the history for Back', () => {
    const result = open({ goBack: true });
    act(() => result.current.onSearch('kroger'));
    act(() => result.current.keepForBack());

    expect(result.current.location.state).toMatchObject({
      goBack: true,
      search: 'kroger',
    });
  });
});
