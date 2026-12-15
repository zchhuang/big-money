import { useMemo } from 'react';

import * as monthUtils from '@actual-app/core/shared/months';
import { q } from '@actual-app/core/shared/query';
import { getScheduleMonthStart } from '@actual-app/core/shared/schedule-month';
import { skipToken, useQuery } from '@tanstack/react-query';

import { useAccounts } from '#hooks/useAccounts';
import { usePayees } from '#hooks/usePayees';
import { useScheduleAccounts } from '#hooks/useScheduleAccounts';
import { useSchedules } from '#hooks/useSchedules';

import { buildExpectedPayments } from './expectedRows';
import type { ExpectedPayments, ScheduleSource } from './expectedRows';
import { linkedTransactionQueries } from './queries';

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
  const start = getScheduleMonthStart(
    schedules,
    monthUtils.monthFromDate(today),
  );
  const { data: transactions, isError } = useQuery({
    ...linkedTransactionQueries.since(start),
    ...(isLoading && { queryFn: skipToken }),
    // A changed schedule can need older payments; the page stays meanwhile.
    placeholderData: previous => previous,
  });
  const accounts = useScheduleAccounts();
  const { data: accountList } = useAccounts();
  const { data: payeeList } = usePayees();

  if (error || isError) {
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
    accounts,
    accountNames: new Map(accountList.map(({ id, name }) => [id, name])),
    payeeNames: new Map(payeeList.map(({ id, name }) => [id, name])),
  };
  return {
    kind: 'ready',
    source,
    ...buildExpectedPayments({ ...source, transactions, today }),
  };
}
