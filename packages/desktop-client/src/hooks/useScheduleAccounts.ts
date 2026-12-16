import {
  readOwedAccounts,
  toScheduleAccounts,
} from '@actual-app/core/shared/schedule-accounts';
import type { ScheduleAccounts } from '@actual-app/core/shared/schedule-kind';
import { useQuery } from '@tanstack/react-query';

import { aqlQuery } from '#queries/aqlQuery';
import { useSelector } from '#redux';

import { useAccounts } from './useAccounts';
import { usePayees } from './usePayees';

/**
 * What tells one kind of schedule from another: the accounts behind transfer
 * payees, and which of them look like loans. Read from the budget alone, so a
 * loan does not stop being one when the server is out of reach.
 *
 * Null until it is known; figures wait for it.
 */
export function useScheduleAccounts(): ScheduleAccounts | null {
  const { data: accounts } = useAccounts();
  const { data: payees } = usePayees();
  const prefs = useSelector(state => state.prefs.synced);
  const offBudget = (accounts ?? [])
    .filter(account => account.offbudget === 1)
    .map(account => account.id);
  const { data: owed } = useQuery({
    queryKey: ['schedules', 'owed-accounts', offBudget],
    queryFn: () => readOwedAccounts(aqlQuery, offBudget),
    enabled: accounts != null,
    placeholderData: previous => previous,
  });

  if (accounts == null || payees == null || owed == null) {
    return null;
  }
  return toScheduleAccounts({
    accounts,
    payees,
    owed,
    choiceOf: id => prefs[`wealth-class-${id}`],
  });
}
