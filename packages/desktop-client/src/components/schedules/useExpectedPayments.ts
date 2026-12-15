import { useMemo } from 'react';

import * as monthUtils from '@actual-app/core/shared/months';
import { q } from '@actual-app/core/shared/query';
import { getScheduleMonthStart } from '@actual-app/core/shared/schedule-month';
import type { ScheduleTransaction } from '@actual-app/core/shared/schedule-month';

import { useAccounts } from '#hooks/useAccounts';
import { usePayees } from '#hooks/usePayees';
import { useQuery } from '#hooks/useQuery';
import { useScheduleAccounts } from '#hooks/useScheduleAccounts';
import { useSchedules } from '#hooks/useSchedules';

import { buildExpectedPayments } from './expectedRows';
import type { ExpectedPayments } from './expectedRows';

export type ExpectedPaymentsResult =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | ({ kind: 'ready' } & ExpectedPayments);

/** Every schedule and this month's payments, from the budget on this device. */
export function useExpectedPayments(today: string): ExpectedPaymentsResult {
  const schedulesQuery = useMemo(() => q('schedules').select('*'), []);
  const { schedules, isLoading, error } = useSchedules({
    query: schedulesQuery,
  });
  const start = isLoading
    ? null
    : getScheduleMonthStart(schedules, monthUtils.monthFromDate(today));
  const { data: transactions, error: transactionsError } =
    useQuery<ScheduleTransaction>(
      () =>
        start == null
          ? null
          : q('transactions')
              .filter({ schedule: { $ne: null }, date: { $gte: start } })
              .options({ splits: 'none' })
              .select(['id', 'schedule', 'account', 'date', 'amount']),
      [start],
    );
  const accounts = useScheduleAccounts();
  const { data: accountList } = useAccounts();
  const { data: payeeList } = usePayees();

  if (error || (start != null && transactionsError)) {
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
  return {
    kind: 'ready',
    ...buildExpectedPayments({
      schedules,
      transactions,
      accounts,
      accountNames: new Map(accountList.map(({ id, name }) => [id, name])),
      payeeNames: new Map(payeeList.map(({ id, name }) => [id, name])),
      today,
    }),
  };
}
