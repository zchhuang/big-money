import {
  buildOneOffsTally,
  getOneOffsQuery,
  getOutsideCategories,
} from '@actual-app/core/shared/one-offs';
import type { OneOffRow, OneOffsTally } from '@actual-app/core/shared/one-offs';

import { useCategories } from '#hooks/useCategories';
import { useQuery } from '#hooks/useQuery';

import { useOutsideMonthPrefs } from './useOutsideMonth';

export type OneOffsState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  /** No group is kept outside the month, and nothing was sorted. */
  | { kind: 'none' }
  | { kind: 'ready'; tally: OneOffsTally };

/** One year of what is kept outside the month (L064). */
export function useOneOffs(year: string): OneOffsState {
  const { groups: outside, sorted } = useOutsideMonthPrefs();
  const { data: categories, error: categoriesError } = useCategories();
  const grouped = categories?.grouped ?? [];
  const inGroups = getOutsideCategories(grouped, outside);
  const isNone = getOneOffsQuery(year, inGroups, sorted) === null;
  // The query is made anew from what it reads, so it is keyed by that.
  const categoryKey = [...inGroups].sort().join(',');
  const sortedKey = JSON.stringify(sorted);
  const { data, error } = useQuery<OneOffRow>(
    () =>
      getOneOffsQuery(
        year,
        new Set(categoryKey === '' ? [] : categoryKey.split(',')),
        JSON.parse(sortedKey),
      ),
    [year, categoryKey, sortedKey],
  );

  if (categoriesError) return { kind: 'failed' };
  if (categories == null) return { kind: 'loading' };
  if (isNone) return { kind: 'none' };
  if (error) return { kind: 'failed' };
  if (data == null) return { kind: 'loading' };
  return {
    kind: 'ready',
    tally: buildOneOffsTally({
      year,
      groups: grouped,
      outside,
      sorted,
      rows: data,
    }),
  };
}
