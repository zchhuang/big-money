import {
  getLeftOutIds,
  getLeftOutPaymentsQuery,
  NOTHING_OUTSIDE_MONTH,
} from '@actual-app/core/shared/one-offs';
import type {
  LeftOutPayment,
  OutsideMonth,
} from '@actual-app/core/shared/one-offs';
import {
  parseDismissedSpending,
  parseOutsideMonthGroups,
  parseSortedSpending,
} from '@actual-app/core/shared/outside-month';

import { useQuery } from '#hooks/useQuery';
import { useSyncedPref } from '#hooks/useSyncedPref';

export type OutsideMonthState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; outside: OutsideMonth };

/** The synced choices of L064, as `shared/outside-month` reads them. */
export function useOutsideMonthPrefs() {
  const [groups] = useSyncedPref('budget-outside-month-groups');
  const [sorted] = useSyncedPref('budget-sorted-spending');
  const [dismissed] = useSyncedPref('budget-dismissed-spending');
  return {
    groups: parseOutsideMonthGroups(groups),
    sorted: parseSortedSpending(sorted),
    dismissed: parseDismissedSpending(dismissed),
  };
}

/**
 * What the days of `start` to `end` leave out of the month: the groups kept
 * outside it and the sorted payments. With neither, nothing is read and the
 * readers are as they were.
 */
export function useOutsideMonth(start: string, end: string): OutsideMonthState {
  const { groups, sorted } = useOutsideMonthPrefs();
  const key = getLeftOutIds(sorted).join(',');
  const { data, error } = useQuery<LeftOutPayment>(
    () =>
      key === '' ? null : getLeftOutPaymentsQuery(key.split(','), start, end),
    [key, start, end],
  );
  if (key === '') {
    return {
      kind: 'ready',
      outside:
        groups.size === 0 ? NOTHING_OUTSIDE_MONTH : { groups, payments: [] },
    };
  }
  if (error) return { kind: 'failed' };
  if (data == null) return { kind: 'loading' };
  return { kind: 'ready', outside: { groups, payments: data } };
}
