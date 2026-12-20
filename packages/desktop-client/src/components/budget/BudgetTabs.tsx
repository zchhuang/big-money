import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { Link } from '#components/common/Link';
import { ViewTabs } from '#components/common/ViewTabs';

/** The views of Budget: months side by side, or the table of one. With
 * where the categories both show are changed. */
export function BudgetTabs() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 0,
        borderBottom: `1px solid ${theme.tableBorder}`,
      }}
    >
      <ViewTabs
        label={t('Budget views')}
        tabs={[
          { to: '/budget', label: t('Over time') },
          {
            to: '/budget/table',
            label: t('Table'),
            also: ['/budget/classic'],
          },
          { to: '/budget/check', label: t('Check') },
        ]}
        style={{ flex: 1, borderBottom: 'none' }}
      />
      <Link
        variant="internal"
        to="/settings/categories"
        style={{
          flexShrink: 0,
          fontSize: 13,
          color: theme.pageTextSubdued,
          ...(isNarrowWidth && {
            display: 'flex',
            alignItems: 'center',
            minHeight: 44,
          }),
        }}
      >
        <Trans>Edit categories</Trans>
      </Link>
    </View>
  );
}
