import { useTranslation } from 'react-i18next';

import { ViewTabs } from '#components/common/ViewTabs';

/** The views of Wealth. The balance sheet is home. */
export function WealthTabs() {
  const { t } = useTranslation();
  return (
    <ViewTabs
      label={t('Wealth views')}
      tabs={[
        { to: '/wealth', label: t('Balance sheet') },
        { to: '/wealth/made-of', label: t("What it's made of") },
        { to: '/wealth/moved', label: t('What moved it') },
      ]}
    />
  );
}
