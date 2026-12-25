import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Text } from '@actual-app/components/text';
import { View } from '@actual-app/components/view';
import { useQuery } from '@tanstack/react-query';

import { describeError } from '#components/banksync/connectionStatus';
import { Link } from '#components/common/Link';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { MobilePageHeader, Page } from '#components/Page';
import { useServerURL } from '#components/ServerContext';
import { WealthAlert } from '#components/wealth/WealthAlert';

import { CurrencyPortfolio } from './CurrencyPortfolio';
import { ORDERS_PATH, PortfolioLink, WATCHLISTS_PATH } from './PortfolioLink';
import { PortfolioLoading } from './PortfolioLoading';
import { PortfolioNote } from './PortfolioNote';
import { PortfolioUnavailable } from './PortfolioUnavailable';
import { PortfolioError, portfolioQueries } from './queries';
import { SecuritySearch } from './SecuritySearch';

/**
 * The portfolio (W5.1): what it is worth and why that changed, each account,
 * then every holding in one table. A figure the server does not know reads
 * "unknown", never zero.
 */
export function PortfolioPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const portfolio = useQuery(portfolioQueries.holdings());
  // Market data is on the server.
  const serverURL = useServerURL();

  let body: ReactNode;
  if (portfolio.isPending) {
    body = <PortfolioLoading />;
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
    body = <PortfolioUnavailable />;
  } else if (portfolio.data.portfolio.accounts.length === 0) {
    body = (
      <PortfolioNote>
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
      </PortfolioNote>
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
      width="columns"
      header={
        isNarrowWidth ? (
          <MobilePageHeader title={t('Portfolio')} privacyToggle />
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
          paddingBottom: MOBILE_NAV_HEIGHT,
        }}
      >
        {serverURL && (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 16,
            }}
          >
            <View style={{ flex: 1, minWidth: 240, maxWidth: 480 }}>
              <SecuritySearch />
            </View>
            <nav
              aria-label={t('Portfolio pages')}
              style={{ display: 'flex', gap: 16 }}
            >
              <PortfolioLink to={WATCHLISTS_PATH}>
                <Trans>Watchlists</Trans>
              </PortfolioLink>
              <PortfolioLink to={ORDERS_PATH}>
                <Trans>Orders</Trans>
              </PortfolioLink>
            </nav>
          </View>
        )}
        {body}
      </View>
    </Page>
  );
}
