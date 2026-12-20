import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { useBudgetActions } from '#budget';
import { BudgetTabs } from '#components/budget/BudgetTabs';
import { useBudgetLink } from '#components/budget/overTime/useBudgetLink';
import { useBudgetOverTime } from '#components/budget/overTime/useBudgetOverTime';
import { Link } from '#components/common/Link';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { MobilePageHeader, Page } from '#components/Page';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { useLocalPref } from '#hooks/useLocalPref';
import { useUndo } from '#hooks/useUndo';

import { YearGridContent } from './YearGridContent';

/** Budget's table: each category across the months before the one chosen. */
export function BudgetTablePage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  // Over time keeps its month here too, so both views show the same one.
  const [startMonth, setStartMonth] = useLocalPref('budget.startMonth');
  useBudgetLink(setStartMonth);
  const state = useBudgetOverTime(startMonth || monthUtils.currentMonth());
  const applyBudgetAction = useBudgetActions();
  const { showUndoNotification } = useUndo();

  function onBudgetAction(month: string, type: string, args?: unknown) {
    // The menus shared with Over time name their actions as plain strings.
    applyBudgetAction.mutate({ month, type, args } as Parameters<
      typeof applyBudgetAction.mutate
    >[0]);
    if (isNarrowWidth && args !== undefined) {
      showUndoNotification({ message: t('Budget changed.') });
    }
  }

  return (
    <Page
      header={
        isNarrowWidth ? (
          <MobilePageHeader title={t('Budget')} privacyToggle />
        ) : (
          t('Budget')
        )
      }
    >
      <View
        data-testid="budget-year-grid"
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
          <YearGridContent
            {...state}
            onSelectMonth={setStartMonth}
            onBudgetAction={onBudgetAction}
          />
        )}
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>
            Notes, goals and category menus are in the{' '}
            <Link variant="internal" to="/budget/classic">
              classic table
            </Link>
            .
          </Trans>
        </span>
      </View>
    </Page>
  );
}
