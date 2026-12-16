import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import type { Total } from '@actual-app/core/shared/wealth/wealthModel';

/** How many accounts a figure leaves out, shown beside that figure. */
export function UnknownCount({
  total,
  testId,
}: {
  total: Total;
  testId?: string;
}) {
  const { t } = useTranslation();
  if (total.value === null || total.unknown === 0) return null;
  return (
    <div
      data-testid={testId}
      style={{ fontSize: 11, color: theme.pageTextSubdued }}
    >
      {t('{{count}} unknown', { count: total.unknown })}
    </div>
  );
}
