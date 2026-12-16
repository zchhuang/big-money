import { useTranslation } from 'react-i18next';

import type { Spending } from '@actual-app/core/shared/budget-over-time';
import * as monthUtils from '@actual-app/core/shared/months';

import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { usePrivacyMode } from '#hooks/usePrivacyMode';

/** A month and its figures in a sentence; only the month in privacy mode. */
export function useMonthTitle() {
  const { t } = useTranslation();
  const locale = useLocale();
  const format = useFormat();
  const isPrivate = usePrivacyMode();

  return ({ month, spent, budgeted }: Spending & { month: string }) => {
    const name = monthUtils.format(month, 'MMMM yyyy', locale);
    return isPrivate
      ? name
      : t('{{month}}: spent {{spent}} of {{budgeted}}', {
          month: name,
          spent: format(spent, 'financial'),
          budgeted: format(budgeted, 'financial'),
        });
  };
}
