import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useParams } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { useQuery } from '@tanstack/react-query';

import { describeError } from '#components/banksync/connectionStatus';
import { ViewTabs } from '#components/common/ViewTabs';
import { applyOrder } from '#components/reorder/savedOrder';
import { useSavedOrder } from '#components/reorder/useSavedOrder';
import { WealthAlert } from '#components/wealth/WealthAlert';

import { AccountContent } from './AccountContent';
import { bySize, isTotalPartial } from './portfolioFigures';
import { accountPath, PortfolioLink } from './PortfolioLink';
import { PortfolioLoading } from './PortfolioLoading';
import { PortfolioNote } from './PortfolioNote';
import { PortfolioSubpage } from './PortfolioSubpage';
import { PortfolioUnavailable } from './PortfolioUnavailable';
import { PortfolioError, portfolioQueries } from './queries';

/** One investment account (W5.1), at its own address. */
export function AccountPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { accountId = '' } = useParams();
  const account = useQuery(portfolioQueries.account(accountId));
  // For the other accounts' tabs and this one's share. The page stands
  // without it.
  const { data: rest } = useQuery(portfolioQueries.holdings());
  const [accountOrder] = useSavedOrder('portfolio-account-order');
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
    const totals = portfolio?.totals.find(
      entry =>
        entry.currency.code === currency.code &&
        entry.currency.scale === currency.scale,
    );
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
            tabs={applyOrder(
              [...portfolio.accounts].sort(bySize),
              entry => entry.accountId,
              accountOrder,
            ).map(entry => ({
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
            portfolio !== null && isTotalPartial(portfolio, currency)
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
  return <PortfolioSubpage title={title}>{body}</PortfolioSubpage>;
}
