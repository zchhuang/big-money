import { useEffect, useEffectEvent } from 'react';
import { useSearchParams } from 'react-router';

import * as monthUtils from '@actual-app/core/shared/months';

import { useAlertAction } from '#components/alerts/useAlerts';

/** The category a link opened Budget at, as `/budget?category=<id>`. */
export function useLinkedCategory() {
  const [searchParams] = useSearchParams();
  return searchParams.get('category');
}

/** An alert links to this month, and counts as read once it is opened. */
export function useBudgetLink(onSelectMonth: (month: string) => void) {
  const [searchParams] = useSearchParams();
  const alert = searchParams.get('alert');
  const { mutate } = useAlertAction();
  const open = useEffectEvent((id: string) => {
    onSelectMonth(monthUtils.currentMonth());
    mutate({ action: 'read', ids: [id] });
  });
  useEffect(() => {
    if (alert) open(alert);
  }, [alert]);
}
