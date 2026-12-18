import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { countUnmapped } from '@actual-app/core/shared/wealth/buildAccounts';

import { Link } from '#components/common/Link';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { MobilePageHeader, Page } from '#components/Page';

import { CompositionContent } from './CompositionContent';
import { MovementContent } from './MovementContent';
import { useWealth } from './useWealth';
import { WealthAlert } from './WealthAlert';
import { WealthContent } from './WealthContent';
import { WealthFailures } from './WealthFailures';
import { WealthTabs } from './WealthTabs';

const VIEWS = {
  'balance-sheet': WealthContent,
  'made-of': CompositionContent,
  moved: MovementContent,
};

/**
 * The home page (W9.1): net worth, its year, and every account that makes
 * it up. A figure the app does not know reads "unknown", never zero, and a
 * total that leaves an account out says so.
 */
export function WealthPage({
  view = 'balance-sheet',
}: {
  view?: keyof typeof VIEWS;
}) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const wealth = useWealth();

  let body: ReactNode;
  if (wealth.kind === 'loading') {
    body = (
      <View style={{ alignItems: 'center', padding: 30 }}>
        <AnimatedLoading
          aria-label={t('Loading your accounts')}
          style={{
            width: 20,
            height: 20,
            color: theme.pageTextDark,
            ...styles.delayedFadeIn,
          }}
        />
      </View>
    );
  } else if (wealth.kind === 'failed') {
    body = (
      <WealthAlert onRetry={wealth.retry}>
        <Trans>Your accounts could not be loaded.</Trans>
      </WealthAlert>
    );
  } else if (wealth.accounts.length === 0) {
    const unmapped = countUnmapped(wealth.sources);
    body = (
      <>
        <WealthFailures sources={wealth.sources} retry={wealth.retry} />
        <View
          style={{
            alignItems: 'flex-start',
            gap: 12,
            padding: 16,
            border: `1px solid ${theme.tableBorder}`,
            borderRadius: 6,
            backgroundColor: theme.tableBackground,
          }}
        >
          {unmapped > 0 ? (
            <>
              <span>
                {t(
                  '{{count}} connected accounts are not in this budget. Choose a budget account for each, and they add up here.',
                  {
                    count: unmapped,
                    defaultValue_one:
                      '{{count}} connected account is not in this budget. Choose a budget account for it, and it adds up here.',
                  },
                )}
              </span>
              <Link variant="button" buttonVariant="primary" to="/connections">
                <Trans>Choose where they go</Trans>
              </Link>
            </>
          ) : (
            <>
              <span>
                <Trans>
                  Nothing to add up yet. Connect your banks, cards, investments
                  and loans, and your net worth shows here.
                </Trans>
              </span>
              <Link variant="button" buttonVariant="primary" to="/connections">
                <Trans>Connect an account</Trans>
              </Link>
            </>
          )}
        </View>
      </>
    );
  } else {
    const Content = VIEWS[view];
    body = (
      <>
        <WealthFailures sources={wealth.sources} retry={wealth.retry} />
        <Content {...wealth} />
      </>
    );
  }

  return (
    <Page
      width="columns"
      header={
        isNarrowWidth ? (
          <MobilePageHeader title={t('Wealth')} privacyToggle />
        ) : (
          t('Wealth')
        )
      }
    >
      <View
        style={{
          marginTop: 10,
          flexShrink: 0,
          gap: 14,
          paddingBottom: isNarrowWidth ? MOBILE_NAV_HEIGHT + 20 : 24,
        }}
      >
        <WealthTabs />
        {body}
      </View>
    </Page>
  );
}
