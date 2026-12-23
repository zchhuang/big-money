import type { ChangePeriod } from '@actual-app/core/shared/wealth/wealthModel';

import { useLocalPref } from '#hooks/useLocalPref';

/** What Wealth's changes are measured over; every tab keeps the last choice. */
export function useChangePeriod(): [
  ChangePeriod,
  (period: ChangePeriod) => void,
] {
  const [period, setPeriod] = useLocalPref('wealth.changePeriod');
  return [period ?? 'month', setPeriod];
}
