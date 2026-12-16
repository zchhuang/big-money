import { useTranslation } from 'react-i18next';

import { useOverdueCount } from './useOverdueCount';
import { useScheduleSuggestionCount } from './useScheduleSuggestionCount';

/**
 * What the navigation says of Schedules: overdue payments, as its page counts
 * them, and found payments to review.
 */
export function useScheduleAttention() {
  const { t } = useTranslation();
  const overdue = useOverdueCount();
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
