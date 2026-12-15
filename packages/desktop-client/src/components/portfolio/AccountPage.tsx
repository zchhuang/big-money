import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useParams } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { useQuery } from '@tanstack/react-query';

import { describeError } from '#components/banksync/connectionStatus';
import { ViewTabs } from '#components/common/ViewTabs';
import { MobileBackButton } from '#components/mobile/MobileBackButton';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { MobilePageHeader, Page, PageHeader } from '#components/Page';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { useNavigate } from '#hooks/useNavigate';

import { AccountContent } from './AccountContent';
import { bySize } from './portfolioFigures';
import { accountPath, PortfolioLink } from './PortfolioLink';
import { PortfolioLoading } from './PortfolioLoading';
import { PortfolioNote } from './PortfolioNote';
import { PortfolioUnavailable } from './PortfolioUnavailable';
import { PortfolioError, portfolioQueries } from './queries';

/** One investment account (W5.1), at its own address. */
export function AccountPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const navigate = useNavigate();
  const { accountId = '' } = useParams();
  const account = useQuery(portfolioQueries.account(accountId));
  // For the other accounts' tabs and this one's share. The page stands
  // without it.
  const { data: rest } = useQuery(portfolioQueries.holdings());
  const portfolio = rest?.kind === 'ready' ? rest.portfolio : null;

  let body: ReactNode;
  if (account.isPending) {
    body = <PortfolioLoading />;
  } else if (account.data === undefined) {
    const reason =
      account.error instanceof PortfolioError
        ? account.error.reason
        : 'internal';
    body = (
      <WealthAlert onRetry={() => void account.refetch()}>
        <Trans>The account could not be loaded.</Trans>{' '}
        {describeError(t, reason)}
      </WealthAlert>
    );
  } else if (account.data.kind === 'unavailable') {
    body = <PortfolioUnavailable />;
  } else if (account.data.kind === 'not-found') {
    body = (
      <PortfolioNote>
        <Trans>There is no investment account of yours at this address.</Trans>
        {/* The phone's header has the way back. */}
        {!isNarrowWidth && (
          <span>
            <PortfolioLink to="/portfolio">
              <Trans>See your portfolio</Trans>
            </PortfolioLink>
          </span>
        )}
      </PortfolioNote>
    );
  } else {
    const { detail } = account.data;
    const { currency } = detail.account;
    const isSameCurrency = (entry: { currency: typeof currency }) =>
      entry.currency.code === currency.code &&
      entry.currency.scale === currency.scale;
    const totals = portfolio?.totals.find(isSameCurrency);
    body = (
      <>
        {account.isRefetchError && (
          <WealthAlert onRetry={() => void account.refetch()}>
            <Trans>Could not refresh. These are the last figures read.</Trans>
          </WealthAlert>
        )}
        {portfolio && portfolio.accounts.length > 1 && (
          <ViewTabs
            label={t('Investment accounts')}
            tabs={[...portfolio.accounts].sort(bySize).map(entry => ({
              to: accountPath(entry.accountId),
              label: entry.name,
            }))}
          />
        )}
        <AccountContent
          // A search or a range chosen for one account is not the next one's.
          key={detail.account.accountId}
          detail={detail}
          portfolioTotal={totals?.total ?? null}
          isPortfolioPartial={
            (totals?.unknownValues ?? 0) > 0 ||
            (portfolio?.accounts.some(
              entry => entry.state === 'no-holdings' && isSameCurrency(entry),
            ) ??
              false)
          }
          isOnlyCurrency={
            portfolio?.accounts.every(
              entry => entry.currency.code === currency.code,
            ) ?? true
          }
        />
      </>
    );
  }

  const title =
    account.data?.kind === 'ready'
      ? account.data.detail.account.name
      : t('Investment account');
  return (
    <Page
      header={
        isNarrowWidth ? (
          <MobilePageHeader
            title={title}
            leftContent={
              <MobileBackButton onPress={() => void navigate('/portfolio')} />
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
              <PortfolioLink to="/portfolio">
                <Trans>Portfolio</Trans>
              </PortfolioLink>
            </nav>
            <PageHeader title={title} />
          </View>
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
