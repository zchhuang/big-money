import { useMemo } from 'react';

import { q } from '@actual-app/core/shared/query';
import type { ScheduleTransaction } from '@actual-app/core/shared/schedule-month';
import { getLinkedTransactionsQuery } from '@actual-app/core/shared/schedules';

import { useAccounts } from '#hooks/useAccounts';
import { usePayees } from '#hooks/usePayees';
import { useQuery } from '#hooks/useQuery';
import { useScheduleAccounts } from '#hooks/useScheduleAccounts';
import { useSchedules } from '#hooks/useSchedules';

import { buildExpectedPayments } from './expectedRows';
import type { ExpectedPayments, ScheduleSource } from './expectedRows';

export type ExpectedPaymentsResult =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | ({ kind: 'ready'; source: ScheduleSource } & ExpectedPayments);

/** Every schedule and this month's payments, from the budget on this device. */
export function useExpectedPayments(today: string): ExpectedPaymentsResult {
  const schedulesQuery = useMemo(() => q('schedules').select('*'), []);
  const { schedules, isLoading, error } = useSchedules({
    query: schedulesQuery,
  });
  const { data: transactions, error: transactionsError } =
    useQuery<ScheduleTransaction>(getLinkedTransactionsQuery, []);
  const accounts = useScheduleAccounts();
  const { data: accountList } = useAccounts();
  const { data: payeeList } = usePayees();

  if (error || transactionsError) {
    return { kind: 'failed' };
  }
  if (
    isLoading ||
    transactions == null ||
    accounts == null ||
    accountList == null ||
    payeeList == null
  ) {
    return { kind: 'loading' };
  }
  const source = {
    schedules,
    transactions,
    accounts,
    accountNames: new Map(accountList.map(({ id, name }) => [id, name])),
    payeeNames: new Map(payeeList.map(({ id, name }) => [id, name])),
  };
  return {
    kind: 'ready',
    source,
    ...buildExpectedPayments({ ...source, today }),
  };
}
