import { useMemo } from 'react';

import { send } from '@actual-app/core/platform/client/connection';
import { q } from '@actual-app/core/shared/query';
import type { ScheduleTransaction } from '@actual-app/core/shared/schedule-month';
import { getLinkedTransactionsQuery } from '@actual-app/core/shared/schedules';
import { useQuery as useBackendQuery } from '@tanstack/react-query';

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
  const { data: createdDates, isError: isCreatedUnknown } = useBackendQuery({
    queryKey: ['schedules', 'created', schedules.map(({ id }) => id).sort()],
    queryFn: () => send('schedule/get-created-dates'),
    // It only asks this device, so it works offline too.
    networkMode: 'always',
    placeholderData: previous => previous,
  });

  if (error || transactionsError) {
    return { kind: 'failed' };
  }
  if (
    isLoading ||
    transactions == null ||
    accounts == null ||
    accountList == null ||
    payeeList == null ||
    (createdDates == null && !isCreatedUnknown)
  ) {
    return { kind: 'loading' };
  }
  const source = {
    schedules,
    transactions,
    accounts,
    accountNames: new Map(accountList.map(({ id, name }) => [id, name])),
    payeeNames: new Map(payeeList.map(({ id, name }) => [id, name])),
    createdDates: createdDates ?? {},
  };
  return {
    kind: 'ready',
    source,
    ...buildExpectedPayments({ ...source, today }),
  };
}
