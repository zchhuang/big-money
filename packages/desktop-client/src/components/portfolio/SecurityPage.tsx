import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useParams } from 'react-router';

import { View } from '@actual-app/components/view';
import { useQuery } from '@tanstack/react-query';

import { MarketGapNote } from './MarketGapNote';
import { holdingOf } from './marketPrices';
import { PlanOrderButton } from './PlanOrderButton';
import { PortfolioLoading } from './PortfolioLoading';
import { PortfolioNote } from './PortfolioNote';
import { PortfolioSubpage } from './PortfolioSubpage';
import { PriceChart } from './PriceChart';
import { marketQueries, portfolioQueries } from './queries';
import { SecurityFigures } from './SecurityFigures';
import { SecurityOrders } from './SecurityOrders';
import { SecuritySummary } from './SecuritySummary';
import { WatchlistStar } from './WatchlistStar';

/** A ticker as the server takes it (market-data `parseSymbol`), or null. */
function tickerOf(value: string): string | null {
  const symbol = value.trim().toUpperCase();
  return /^[A-Z0-9^][A-Z0-9.\-^]{0,11}$/.test(symbol) ? symbol : null;
}

/**
 * Any US stock, ETF or mutual fund, held or not (W5.8): its price now, its
 * chart and its year in figures, from market data. Its history is read the
 * first time it is opened. A holding of it keeps its own page, linked here.
 */
export function SecurityPage() {
  const { t } = useTranslation();
  const { ticker = '' } = useParams();
  const symbol = tickerOf(ticker);
  // The chart's default range: one request serves both.
  const year = useQuery({
    ...marketQueries.history({
      symbol: symbol ?? '',
      range: '1y',
      interval: 'daily',
    }),
    enabled: symbol !== null,
  });
  const quote = useQuery({
    ...marketQueries.quote(symbol ?? ''),
    enabled: symbol !== null && year.data?.kind === 'ready',
  });
  const holdings = useQuery(portfolioQueries.holdings());
  // A ticker opened by its address may not be known as a kind yet (its
  // history does not say): one search says, and the server keeps it.
  const isKindUnknown =
    year.data?.kind === 'ready' &&
    year.data.history.instrument.assetType === null;
  const lookup = useQuery({
    ...marketQueries.search(symbol ?? ''),
    enabled: symbol !== null && isKindUnknown,
  });

  let body: ReactNode;
  let name: string | null = null;
  if (symbol === null) {
    body = (
      <PortfolioNote>
        <Trans>That is not a ticker.</Trans>
      </PortfolioNote>
    );
  } else if (year.isPending) {
    body = <PortfolioLoading />;
  } else if (year.data?.kind !== 'ready') {
    body = (
      <PortfolioNote>
        <MarketGapNote
          reason={year.data?.kind === 'none' ? year.data.reason : 'unavailable'}
          symbol={symbol}
        />
      </PortfolioNote>
    );
  } else {
    const { history } = year.data;
    const found =
      lookup.data?.kind === 'ready'
        ? lookup.data.result.instruments.find(entry => entry.symbol === symbol)
        : undefined;
    const instrument = {
      ...history.instrument,
      assetType: history.instrument.assetType ?? found?.assetType ?? null,
    };
    name = instrument.name;
    const positions =
      holdings.data?.kind === 'ready' ? holdings.data.portfolio.positions : [];
    const currencyCode =
      history.bars.at(-1)?.close.code ??
      (quote.data?.kind === 'ready' ? quote.data.quote.price.code : 'USD');
    body = (
      <View style={{ gap: 24, maxWidth: 760 }}>
        <SecuritySummary
          instrument={instrument}
          quote={quote.data?.kind === 'ready' ? quote.data.quote : null}
          holdingId={holdingOf(positions, symbol, instrument.assetType)}
          actions={
            <>
              <WatchlistStar instrument={instrument} />
              <PlanOrderButton
                symbol={symbol}
                assetType={instrument.assetType}
              />
            </>
          }
        />
        <View role="region" aria-label={t('Price')} style={{ gap: 10 }}>
          <PriceChart
            closes={[]}
            currencyCode={currencyCode}
            listing={{ symbol, assetType: instrument.assetType }}
            averageCost={null}
            activity={[]}
          />
        </View>
        <SecurityOrders symbol={symbol} />
        {history.summary && (
          <SecurityFigures
            summary={history.summary}
            historyStart={history.historyStart}
          />
        )}
      </View>
    );
  }

  const title = [name, symbol].filter(Boolean).join(' · ') || t('Security');
  return <PortfolioSubpage title={title}>{body}</PortfolioSubpage>;
}
