import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { BudgetTabs } from '#components/budget/BudgetTabs';
import { useBudgetLink } from '#components/budget/overTime/useBudgetLink';
import { useBudgetOverTime } from '#components/budget/overTime/useBudgetOverTime';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { MobilePageHeader, Page } from '#components/Page';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { useLocalPref } from '#hooks/useLocalPref';

import { CheckContent } from './CheckContent';

/** Budget's check: the budgets that do not match how the money is spent. */
export function BudgetCheckPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  // The other views keep their month here too, so all show the same one.
  const [startMonth, setStartMonth] = useLocalPref('budget.startMonth');
  useBudgetLink(setStartMonth);
  const state = useBudgetOverTime(startMonth || monthUtils.currentMonth());

  return (
    <Page
      width="columns"
      header={
        isNarrowWidth ? (
          <MobilePageHeader title={t('Budget')} privacyToggle />
        ) : (
          t('Budget')
        )
      }
    >
      <View
        data-testid="budget-check"
        style={{
          marginTop: 10,
          flexShrink: 0,
          gap: 14,
          paddingBottom: isNarrowWidth ? MOBILE_NAV_HEIGHT + 20 : 24,
        }}
      >
        <BudgetTabs />
        {state.kind === 'loading' && (
          <View style={{ alignItems: 'center', padding: 30 }}>
            <AnimatedLoading
              aria-label={t('Loading your budget')}
              style={{ width: 20, height: 20, ...styles.delayedFadeIn }}
            />
          </View>
        )}
        {state.kind === 'failed' && (
          <WealthAlert onRetry={state.retry}>
            <Trans>Your budget could not be loaded.</Trans>
          </WealthAlert>
        )}
        {state.kind === 'ready' && (
          <CheckContent
            budgetType={state.budgetType}
            month={state.month}
            loadingMonth={state.loadingMonth}
            bounds={state.bounds}
            budget={state.budget}
            onSelectMonth={setStartMonth}
          />
        )}
      </View>
    </Page>
  );
}
