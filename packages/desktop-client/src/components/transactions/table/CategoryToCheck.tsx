import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';

/** A category that is only suggested: the transaction has none yet. */
export function CategoryToCheck({ name }: { name: string }) {
  const { t } = useTranslation();
  return (
    <span title={t('Suggested, not set yet')}>
      <span style={{ color: theme.pageTextSubdued }}>{name}</span>{' '}
      <Trans>? check</Trans>
    </span>
  );
}
