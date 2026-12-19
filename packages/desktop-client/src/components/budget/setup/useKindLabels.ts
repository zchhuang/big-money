import { useTranslation } from 'react-i18next';

import type { SpendingKind } from '@actual-app/core/shared/suggested-budget/models';

/** What each kind is called on the page. */
export function useKindLabels(): Record<SpendingKind, string> {
  const { t } = useTranslation();
  return {
    usual: t('Usual'),
    yearly: t('Every year'),
    oneOff: t('One-off'),
    moved: t('Moved, not spent'),
  };
}
