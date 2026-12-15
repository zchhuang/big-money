import { useTranslation } from 'react-i18next';

import { withMinus } from '#components/wealth/wealthLabels';
import { useFormat } from '#hooks/useFormat';
import { usePrivacyMode } from '#hooks/usePrivacyMode';

/**
 * Names a figure that is a button. The name is all that assistive technology
 * reads of it, so the amount is in it, except in privacy mode.
 */
export function useFigureLabel() {
  const { t } = useTranslation();
  const format = useFormat();
  const isPrivate = usePrivacyMode();
  return (name: string, value: number) =>
    isPrivate
      ? name
      : t('{{name}}: {{amount}}', {
          name,
          amount: withMinus(format(value, 'financial')),
        });
}
