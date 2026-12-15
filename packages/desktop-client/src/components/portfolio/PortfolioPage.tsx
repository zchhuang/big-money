import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { useQuery } from '@tanstack/react-query';

import { describeError } from '#components/banksync/connectionStatus';
import { Link } from '#components/common/Link';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { MobilePageHeader, Page } from '#components/Page';
import { WealthAlert } from '#components/wealth/WealthAlert';

import { CurrencyPortfolio } from './CurrencyPortfolio';
import { PortfolioError, portfolioQueries } from './queries';

function Note({ children }: { children: ReactNode }) {
  return (
    <View
      role="status"
      style={{
        gap: 12,
        padding: '12px 16px',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
        backgroundColor: theme.tableBackground,
        color: theme.pageTextSubdued,
      }}
    >
      {children}
    </View>
  );
}

/**
 * The portfolio (W5.1): what it is worth and why that changed, each account,
 * then every holding in one table. A figure the server does not know reads
 * "unknown", never zero.
 */
export function PortfolioPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const portfolio = useQuery(portfolioQueries.holdings());

  let body: ReactNode;
  if (portfolio.isPending) {
    body = (
      <View style={{ alignItems: 'center', padding: 30 }}>
        <AnimatedLoading
          aria-label={t('Loading portfolio')}
          style={{
            width: 20,
            height: 20,
            color: theme.pageTextDark,
            ...styles.delayedFadeIn,
          }}
        />
      </View>
    );
  } else if (portfolio.data === undefined) {
    // A failed refresh keeps the last figures; this is a first load that
    // failed.
    const reason =
      portfolio.error instanceof PortfolioError
        ? portfolio.error.reason
        : 'internal';
    body = (
      <WealthAlert onRetry={() => void portfolio.refetch()}>
        <Trans>The portfolio could not be loaded.</Trans>{' '}
        {describeError(t, reason)}
      </WealthAlert>
    );
  } else if (portfolio.data.kind === 'unavailable') {
    body = (
      <Note>
        <Text>
          <Trans>
            Investments come from your server. They show here once you are
            signed in, this budget syncs with it, and the server has bank
            connections set up.
          </Trans>
        </Text>
      </Note>
    );
  } else if (portfolio.data.portfolio.accounts.length === 0) {
    body = (
      <Note>
        <Text>
          <Trans>
            No investment accounts yet. Connect a brokerage in Connections and
            its holdings show here.
          </Trans>
        </Text>
        <Link
          variant="button"
          buttonVariant="primary"
          to="/connections"
          style={{ alignSelf: 'flex-start' }}
        >
          <Trans>Open Connections</Trans>
        </Link>
      </Note>
    );
  } else {
    const { portfolio: data } = portfolio.data;
    const currencies = new Map(
      data.accounts.map(({ currency }) => [
        `${currency.code}:${currency.scale}`,
        currency,
      ]),
    );
    body = (
      <>
        {/* A previous read's figures stay; the failure shows above them. */}
        {portfolio.isRefetchError && (
          <WealthAlert onRetry={() => void portfolio.refetch()}>
            <Trans>Could not refresh. These are the last figures read.</Trans>
          </WealthAlert>
        )}
        {[...currencies]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, currency]) => (
            <CurrencyPortfolio
              key={key}
              portfolio={data}
              currency={currency}
              isOneOfSeveral={currencies.size > 1}
            />
          ))}
      </>
    );
  }

  return (
    <Page
      header={
        isNarrowWidth ? (
          <MobilePageHeader title={t('Portfolio')} />
        ) : (
          t('Portfolio')
        )
      }
    >
      <View
        style={{
          marginTop: 10,
          flexShrink: 0,
          gap: 16,
          maxWidth: 1400,
          paddingBottom: MOBILE_NAV_HEIGHT,
        }}
      >
        {body}
      </View>
    </Page>
  );
}
