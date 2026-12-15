import { useTranslation } from 'react-i18next';

import { NavigationCount } from '#components/navigation/NavigationCount';

import { useScheduleSuggestionCount } from './useScheduleSuggestionCount';

/** Recurring suggestions to review, beside Schedules in the navigation. */
export function SuggestionCount() {
  const { t } = useTranslation();
  const count = useScheduleSuggestionCount();
  return (
    <NavigationCount
      count={count}
      label={
        count === 1
          ? t(', 1 suggestion to review')
          : t(', {{count}} suggestions to review', { count })
      }
    />
  );
}
