import * as monthUtils from '@actual-app/core/shared/months';

/** How far back a new mapping starts unless the person chooses (PLAID.md). */
export const DEFAULT_START_DAYS = 90;

export function defaultStartDate() {
  return monthUtils.subDays(monthUtils.currentDay(), DEFAULT_START_DAYS);
}
