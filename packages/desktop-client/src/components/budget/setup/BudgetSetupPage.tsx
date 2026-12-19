import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { SpendingKind } from '@actual-app/core/shared/suggested-budget/models';

import { MobileBackButton } from '#components/mobile/MobileBackButton';
import { MobilePageHeader, Page, PageHeader } from '#components/Page';
import { PortfolioLink as TextLink } from '#components/portfolio/PortfolioLink';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { useLocalPref } from '#hooks/useLocalPref';
import { useNavigate } from '#hooks/useNavigate';

import { BudgetSetupContent } from './BudgetSetupContent';
import { DEFAULT_WINDOW } from './setupModel';
import type { Choices } from './setupModel';
import { useBudgetSetup } from './useBudgetSetup';

/**
 * Budget setup, `/budget/setup` (L064, `plans/w9-3-budget-setup.md`): a year
 * of spending looked back on, what was not usual sorted, the amounts, and one
 * change that Undo takes back. Nothing is written before the last step.
 */
export function BudgetSetupPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const navigate = useNavigate();
  // The month the Budget page shows is the one to set up.
  const [startMonth] = useLocalPref('budget.startMonth');
  const [choices, setChoices] = useState<Choices>({});
  const [window, setWindow] = useState<number>(DEFAULT_WINDOW);
  const today = monthUtils.currentDay();
  const state = useBudgetSetup(
    startMonth || monthUtils.currentMonth(),
    today,
    choices,
    window,
  );
  const title = t('Set up budget');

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
        data-testid="budget-setup"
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
              aria-label={t('Reading your spending')}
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
          <BudgetSetupContent
            // What was chosen for one month is not for the next.
            key={state.month}
            data={state}
            choices={choices}
            window={window}
            onWindowChange={setWindow}
            onChoose={(id: string, kind: SpendingKind) =>
              setChoices(current => ({ ...current, [id]: kind }))
            }
            onTakeSuggestions={() =>
              setChoices(current => ({
                ...Object.fromEntries(
                  state.items.map(item => [item.transactionId, item.suggested]),
                ),
                ...current,
              }))
            }
          />
        )}
      </View>
    </Page>
  );
}
