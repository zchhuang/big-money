import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';

/** How many of an account's transactions wait in Review, if any. */
export function ToReview({ count }: { count: number | undefined }) {
  const { t } = useTranslation();
  if (!count) return null;
  return (
    <span
      style={{
        display: 'block',
        flexShrink: 0,
        fontSize: 11,
        color: theme.formInputTextHighlight,
      }}
    >
      {t('{{count}} to review', { count })}
    </span>
  );
}
