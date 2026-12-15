import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useParams } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { useQuery } from '@tanstack/react-query';

import { describeError } from '#components/banksync/connectionStatus';
import { WealthAlert } from '#components/wealth/WealthAlert';

import { CurrencyHolding } from './CurrencyHolding';
import { PortfolioLink } from './PortfolioLink';
import { PortfolioLoading } from './PortfolioLoading';
import { PortfolioNote } from './PortfolioNote';
import { PortfolioSubpage } from './PortfolioSubpage';
import { PortfolioUnavailable } from './PortfolioUnavailable';
import { PortfolioError, portfolioQueries } from './queries';

/** One holding at every account that has it (W5.1), at its own address. */
export function HoldingPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { holdingId = '' } = useParams();
  const holding = useQuery(portfolioQueries.holding(holdingId));

  let body: ReactNode;
  if (holding.isPending) {
    body = <PortfolioLoading />;
  } else if (holding.data === undefined) {
    const reason =
      holding.error instanceof PortfolioError
        ? holding.error.reason
        : 'internal';
    body = (
      <WealthAlert onRetry={() => void holding.refetch()}>
        <Trans>The holding could not be loaded.</Trans>{' '}
        {describeError(t, reason)}
      </WealthAlert>
    );
  } else if (holding.data.kind === 'unavailable') {
    body = <PortfolioUnavailable />;
  } else if (holding.data.kind === 'not-found') {
    body = (
      <PortfolioNote>
        <Trans>There is no holding of yours at this address.</Trans>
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
    const { detail } = holding.data;
    // One section for each currency it is or was held in, or traded in
    // before the accounts were first read.
    const traded = new Set(detail.activity.map(({ accountId }) => accountId));
    const currencies = new Map(
      [
        ...detail.history,
        ...detail.accounts.filter(({ accountId }) => traded.has(accountId)),
      ].map(({ currency }) => [`${currency.code}:${currency.scale}`, currency]),
    );
    const isOnlyCurrency =
      new Set(detail.accounts.map(({ currency }) => currency.code)).size <= 1;
    body = (
      <>
        {holding.isRefetchError && (
          <WealthAlert onRetry={() => void holding.refetch()}>
            <Trans>Could not refresh. These are the last figures read.</Trans>
          </WealthAlert>
        )}
        {[...currencies.values()].map(currency => (
          <CurrencyHolding
            // A range chosen for one holding is not the next one's.
            key={`${detail.holdingId}:${currency.code}:${currency.scale}`}
            detail={detail}
            currency={currency}
            isOnlyCurrency={isOnlyCurrency}
          />
        ))}
      </>
    );
  }

  const known = holding.data?.kind === 'ready' ? holding.data.detail : null;
  const title =
    [known?.name, known?.ticker].filter(Boolean).join(' · ') || t('Holding');
  return <PortfolioSubpage title={title}>{body}</PortfolioSubpage>;
}
