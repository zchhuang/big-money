import type { DayFigures } from '@actual-app/core/server/transactions/figures';
import * as monthUtils from '@actual-app/core/shared/months';

import { changeOf } from './transactionFigures';

/** Each month's change, the newest first. */
export function changesByMonth(days: readonly DayFigures[]) {
  const months = new Map<string, number>();
  for (const day of days) {
    const month = monthUtils.monthFromDate(day.date);
    months.set(month, (months.get(month) ?? 0) + changeOf([day]));
  }
  return [...months]
    .map(([month, change]) => ({ month, change }))
    .sort((a, b) => (a.month < b.month ? 1 : -1));
}
