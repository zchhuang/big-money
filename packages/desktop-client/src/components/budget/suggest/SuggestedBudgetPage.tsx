import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { MonthStepper } from '#components/common/MonthStepper';
import { MobileBackButton } from '#components/mobile/MobileBackButton';
import { MobilePageHeader, Page, PageHeader } from '#components/Page';
import { PortfolioLink as TextLink } from '#components/portfolio/PortfolioLink';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { useLocalPref } from '#hooks/useLocalPref';
import { useNavigate } from '#hooks/useNavigate';

import { SuggestedBudgetContent } from './SuggestedBudgetContent';
import { useSuggestedBudget } from './useSuggestedBudget';

/** A budget worked out from the months before, to look over and then apply. */
export function SuggestedBudgetPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const navigate = useNavigate();
  // Both budget views keep their month here, so this is for the one shown.
  const [startMonth, setStartMonth] = useLocalPref('budget.startMonth');
  const [counted, setCounted] = useState<ReadonlySet<string>>(new Set());
  const today = monthUtils.currentDay();
  const state = useSuggestedBudget(
    startMonth || monthUtils.currentMonth(),
    today,
    counted,
  );
  const title = t('Suggested budget');

  return (
    <Page
      width="columns"
      header={
        isNarrowWidth ? (
          <MobilePageHeader
            title={title}
            leftContent={
              <MobileBackButton onPress={() => void navigate('/budget')} />
            }
          />
        ) : (
          <View>
            <nav
              aria-label={t('Up')}
              style={{
                marginLeft: 20,
                fontSize: 12,
                color: theme.pageTextSubdued,
              }}
            >
              <TextLink to="/budget">
                <Trans>Budget</Trans>
              </TextLink>
            </nav>
            <PageHeader title={title} />
          </View>
        )
      }
    >
      <View
        data-testid="suggested-budget"
        style={{
          marginTop: 10,
          flexShrink: 0,
          gap: 18,
          paddingBottom: isNarrowWidth ? 0 : 16,
        }}
      >
        {state.kind === 'loading' && (
          <View style={{ alignItems: 'center', padding: 30 }}>
            <AnimatedLoading
              aria-label={t('Working out a budget')}
              style={{ width: 20, height: 20, ...styles.delayedFadeIn }}
            />
          </View>
        )}
        {state.kind === 'failed' && (
          <WealthAlert onRetry={state.retry}>
            <Trans>Your spending could not be read.</Trans>
          </WealthAlert>
        )}
        {state.kind === 'ready' && (
          <>
            <View style={{ alignSelf: isNarrowWidth ? 'stretch' : 'start' }}>
              <MonthStepper
                month={state.suggestion.month}
                bounds={state.bounds}
                today={today}
                onSelect={setStartMonth}
              />
            </View>
            <SuggestedBudgetContent
              // What was changed for one month is not for the next.
              key={state.suggestion.month}
              {...state}
              onCount={(id, isCounted) =>
                setCounted(current => {
                  const next = new Set(current);
                  if (isCounted) next.add(id);
                  else next.delete(id);
                  return next;
                })
              }
            />
          </>
        )}
      </View>
    </Page>
  );
}
