import { theme } from '@actual-app/components/theme';
import type { ScheduleKind } from '@actual-app/core/shared/schedule-kind';

import type { ExpectedRow } from './expectedRows';

/** The key beside a kind's name; the name carries the meaning. */
export const KIND_COLORS: Record<ScheduleKind, string> = {
  bill: theme.chartSeries1,
  subscription: theme.chartSeries5,
  loan: theme.chartSeries4,
  transfer: theme.chartSeries6,
  income: theme.numberPositive,
};

export function getAmountColor({
  amount,
  flow,
}: Pick<ExpectedRow, 'amount' | 'flow'>) {
  if (!amount || flow === 'transfer') {
    return theme.pageText;
  }
  return amount > 0 ? theme.numberPositive : theme.numberNegative;
}

export function getStateColor({ group, date, occurrences }: ExpectedRow) {
  if (occurrences.some(({ state }) => state === 'overdue')) {
    return theme.numberNegative;
  }
  if (group === 'now') {
    return theme.brand;
  }
  return group === 'soon' && date != null
    ? theme.pageText
    : theme.pageTextSubdued;
}
