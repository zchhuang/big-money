import { useTranslation } from 'react-i18next';

import { ViewTabs } from '#components/common/ViewTabs';

/** The views of Budget: months side by side, or the table of one. */
export function BudgetTabs() {
  const { t } = useTranslation();
  return (
    <ViewTabs
      label={t('Budget views')}
      tabs={[
        { to: '/budget', label: t('Over time') },
        { to: '/budget/table', label: t('Table') },
      ]}
    />
  );
}
