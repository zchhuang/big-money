import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { useBudgetActions } from '#budget';
import { BudgetTabs } from '#components/budget/BudgetTabs';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { MobilePageHeader, Page } from '#components/Page';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { useLocalPref } from '#hooks/useLocalPref';
import { useUndo } from '#hooks/useUndo';

import { OverTimeContent } from './OverTimeContent';
import { useBudgetLink } from './useBudgetLink';
import { useBudgetOverTime } from './useBudgetOverTime';

/** Budget opens here: where the money went, month by month, by group. */
export function BudgetOverTimePage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  // The table keeps its month here too, so both views show the same one.
  const [startMonth, setStartMonth] = useLocalPref('budget.startMonth');
  useBudgetLink(setStartMonth);
  const state = useBudgetOverTime(startMonth || monthUtils.currentMonth());
  const applyBudgetAction = useBudgetActions();
  const { showUndoNotification } = useUndo();

  function onBudgetAction(month: string, type: string, args?: unknown) {
    // The menus shared with the table name their actions as plain strings.
    applyBudgetAction.mutate({ month, type, args } as Parameters<
      typeof applyBudgetAction.mutate
    >[0]);
    // Shown on phones, which have no keyboard to undo with. What fills a
    // whole month says its own.
    if (isNarrowWidth && args !== undefined) {
      showUndoNotification({ message: t('Budget changed.') });
    }
  }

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
        data-testid="budget-over-time"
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
          <OverTimeContent
            {...state}
            onSelectMonth={setStartMonth}
            onBudgetAction={onBudgetAction}
          />
        )}
      </View>
    </Page>
  );
}
