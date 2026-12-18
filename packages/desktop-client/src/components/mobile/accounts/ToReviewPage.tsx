import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { View } from '@actual-app/components/view';

import { MobilePageHeader, Page } from '#components/Page';
import { ReviewLane } from '#components/review/ReviewLane';

import { AccountsTabs } from './AccountsTabs';

/**
 * Accounts' To review tab on a phone: what waits for the person, from every
 * account. A wider window has the lane beside the transactions instead.
 */
export function ToReviewPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const { isNarrowWidth } = useResponsive();
  if (!isNarrowWidth) {
    return (
      <Navigate
        to="/accounts"
        state={{ ...location.state, openReview: true }}
        replace
      />
    );
  }
  return (
    <Page
      header={<MobilePageHeader title={t('Accounts')} privacyToggle />}
      padding={0}
    >
      <AccountsTabs />
      <View style={{ flex: 1, minHeight: 0, padding: '0 10px' }}>
        <ReviewLane
          isAutomaticOpen={!!location.state?.showAutomatic}
          scopeName={t('All accounts')}
        />
      </View>
    </Page>
  );
}
