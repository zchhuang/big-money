import * as monthUtils from '@actual-app/core/shared/months';
import { getScheduleMonth } from '@actual-app/core/shared/schedule-month';
import { useQuery } from '@tanstack/react-query';

import { useScheduleAccounts } from '#hooks/useScheduleAccounts';

import { overdueQueries } from './queries';

/** Overdue payments, as Expected payments counts them; 0 until known. */
export function useOverdueCount() {
  const today = monthUtils.currentDay();
  const { data } = useQuery(overdueQueries.candidates(today));
  const accounts = useScheduleAccounts();
  if (data == null || data.schedules.length === 0 || accounts == null) {
    return 0;
  }
  return getScheduleMonth({
    ...data,
    accounts,
    month: monthUtils.monthFromDate(today),
    today,
  }).overdue.count;
}
