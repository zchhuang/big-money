import { useTranslation } from 'react-i18next';

import * as monthUtils from '@actual-app/core/shared/months';

import { useExpectedPayments } from './useExpectedPayments';
import { useScheduleSuggestionCount } from './useScheduleSuggestionCount';

/**
 * What the navigation says of Schedules: overdue payments, as its page counts
 * them, and found payments to review.
 */
export function useScheduleAttention() {
  const { t } = useTranslation();
  const payments = useExpectedPayments(monthUtils.currentDay());
  const overdue =
    payments.kind === 'ready' ? payments.figures.overdue.count : 0;
  const found = useScheduleSuggestionCount();

  const overdueLabel =
    overdue === 1
      ? t(', 1 overdue payment')
      : t(', {{count}} overdue payments', { count: overdue });
  const foundLabel =
    found === 1
      ? t(', 1 suggestion to review')
      : t(', {{count}} suggestions to review', { count: found });
  return {
    count: overdue + found,
    label: `${overdue > 0 ? overdueLabel : ''}${found > 0 ? foundLabel : ''}`,
  };
}
