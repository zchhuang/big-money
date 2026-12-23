import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { View } from '@actual-app/components/view';
import type {
  PortfolioHoldingDetail,
  PortfolioMoney,
} from '@actual-app/core/types/models';
import { useQuery } from '@tanstack/react-query';

import { isEarned } from './activityLabel';
import { ActivitySection } from './ActivitySection';
import { HoldingHistory } from './HoldingHistory';
import {
  holdingRows,
  latestPriceDay,
  percentOf,
  sortRows,
  totalOf,
} from './holdingRows';
import { HoldingSummary } from './HoldingSummary';
import { LotsSection } from './LotsSection';
import { marketAssetTypeOf } from './marketPrices';
import { reconstructValue, withMarketValue } from './marketValue';
import { bySize, isTotalPartial } from './portfolioFigures';
import { PortfolioNote } from './PortfolioNote';
import { PriceHistory } from './PriceHistory';
import { marketQueries } from './queries';
import { usePortfolioMoney } from './usePortfolioMoney';
import type { PortfolioCurrency } from './usePortfolioMoney';
import { valueGapSentence } from './valueGapText';
import { WhereHeld } from './WhereHeld';

type CurrencyHoldingProps = {
  detail: PortfolioHoldingDetail;
  currency: PortfolioCurrency;
  /** Every account is in this currency, so its figures need no code. */
  isOnlyCurrency: boolean;
};

/** One holding at the accounts of one currency. */
export function CurrencyHolding({
  detail,
  currency,
  isOnlyCurrency,
}: CurrencyHoldingProps) {
  const { t } = useTranslation();
  const { atLeastMediumWidth } = useResponsive();
  const money = usePortfolioMoney(
    currency,
    isOnlyCurrency ? currency.code : null,
  );
  const isOurs = (entry: { currency: PortfolioCurrency }) =>
    entry.currency.code === currency.code &&
    entry.currency.scale === currency.scale;
  const accounts = detail.accounts.filter(isOurs).sort(bySize);
  const names = new Map(accounts.map(entry => [entry.accountId, entry.name]));
  const isHere = ({ accountId }: { accountId: string }) => names.has(accountId);

  const positions = detail.positions.filter(isHere);
  const everything = { search: '', accountId: null, kind: null };
  const day = latestPriceDay(positions);
  const rows = holdingRows(positions, everything, 'combined', day, currency);
  const only = rows.length === 1 ? rows[0] : null;
  const byAccount = sortRows(
    holdingRows(positions, everything, 'account', day, currency),
    { key: 'value', isDescending: true },
  );
  const whole = detail.totals.find(isOurs)?.total;
  const order = [...names.keys()];
  const byAccountSize = (a: { accountId: string }, b: { accountId: string }) =>
    order.indexOf(a.accountId) - order.indexOf(b.accountId);
  const lots = detail.lots.filter(isHere).sort(byAccountSize);
  const closes = detail.closes.filter(
    ({ price }) => price.code === currency.code,
  );
  const activity = detail.activity
    .filter(isHere)
    .sort((a, b) => b.date.localeCompare(a.date) || byAccountSize(a, b));
  // A dividend can be paid in a currency the account is not in: never added
  // to another's.
  const earned = new Map<string, PortfolioMoney>();
  for (const { amount } of activity.filter(isEarned)) {
    const key = `${amount.code}:${amount.scale}`;
    const before = BigInt(earned.get(key)?.minor ?? '0');
    earned.set(key, {
      ...amount,
      minor: (before + BigInt(amount.minor)).toString(),
    });
  }

  // Market data prices it by its ticker and kind (L034); a holding sold has
  // no kind left to match by.
  const assetType = positions[0] ? marketAssetTypeOf(positions[0].type) : null;
  const listing =
    detail.ticker && assetType ? { symbol: detail.ticker, assetType } : null;
  // The value before the first read: daily closes from the day every
  // account's trades are read from.
  const tradedAt = new Set([
    ...positions.map(({ accountId }) => accountId),
    ...activity.map(({ accountId }) => accountId),
  ]);
  const covered = detail.activityCoverage.filter(({ accountId }) =>
    tradedAt.has(accountId),
  );
  const coveredFrom =
    covered.length === tradedAt.size && covered.length > 0
      ? covered.map(({ from }) => from).reduce((a, b) => (a > b ? a : b))
      : null;
  const closesFrom = useQuery({
    ...marketQueries.history({
      symbol: listing?.symbol ?? '',
      from: coveredFrom ?? undefined,
      interval: 'daily',
    }),
    enabled: listing !== null && coveredFrom !== null,
  });
  const serverPoints = detail.history.find(isOurs)?.points ?? [];
  const reconstruction =
    listing && closesFrom.data?.kind === 'ready'
      ? reconstructValue({
          positions,
          activity,
          coverage: detail.activityCoverage,
          accounts,
          bars: closesFrom.data.history.bars,
          currency,
        })
      : listing && coveredFrom === null && tradedAt.size > 0
        ? ({ kind: 'kept', gap: 'no-activity' } as const)
        : null;
  const valuePoints =
    reconstruction?.kind === 'reconstructed'
      ? withMarketValue(serverPoints, reconstruction, currency)
      : serverPoints;

  return (
    <View style={{ gap: 24 }}>
      {rows.length === 0 ? (
        <PortfolioNote>
          {t('You no longer hold this. Its history is below.')}
        </PortfolioNote>
      ) : (
        <HoldingSummary
          label={
            isOnlyCurrency
              ? t('Holding')
              : t('Holding in {{code}}', { code: currency.code })
          }
          rows={rows}
          day={day}
          share={percentOf(
            totalOf(rows).value.value,
            whole ? BigInt(whole.minor) : null,
          )}
          isSharePartial={isTotalPartial(detail, currency)}
          currencyCode={currency.code}
          money={money}
        />
      )}
      <View
        style={{
          flexDirection: atLeastMediumWidth ? 'row' : 'column',
          alignItems: atLeastMediumWidth ? 'flex-start' : 'stretch',
          gap: 24,
        }}
      >
        <View style={{ flex: atLeastMediumWidth ? 1 : undefined, minWidth: 0 }}>
          <HoldingHistory
            points={valuePoints}
            money={money}
            market={
              reconstruction?.kind === 'reconstructed' ? reconstruction : null
            }
            note={
              reconstruction?.kind === 'kept'
                ? valueGapSentence(t, reconstruction.gap)
                : null
            }
          />
        </View>
        {/* A holding sold keeps its prices: they are the market's, not ours. */}
        {(rows.length > 0 || closes.length > 0) && (
          <View
            style={{ width: atLeastMediumWidth ? 380 : undefined, gap: 24 }}
          >
            {rows.length > 0 && (
              <WhereHeld
                rows={byAccount}
                earned={[...earned.values()]}
                money={money}
                names={names}
              />
            )}
            <PriceHistory
              closes={closes}
              price={only?.price ?? null}
              pricedOn={only?.pricedOn ?? null}
              change={
                positions.find(({ dayChange }) => dayChange?.on === day)
                  ?.dayChange ?? null
              }
              gap={only?.dayGap ?? null}
              currencyCode={currency.code}
              isHeld={rows.length > 0}
              listing={listing}
              averageCost={only?.averageCost ?? null}
              activity={activity}
            />
          </View>
        )}
      </View>
      <View
        style={{
          flexDirection: atLeastMediumWidth ? 'row' : 'column',
          flexWrap: 'wrap',
          alignItems: atLeastMediumWidth ? 'flex-start' : 'stretch',
          gap: 24,
        }}
      >
        {lots.length > 0 && (
          <View
            style={{
              flex: atLeastMediumWidth ? '1 1 580px' : undefined,
              minWidth: 0,
            }}
          >
            <LotsSection
              lots={lots}
              currency={currency}
              day={day}
              money={money}
              names={names}
            />
          </View>
        )}
        <View
          style={{
            flex: atLeastMediumWidth ? '1 1 480px' : undefined,
            minWidth: 0,
          }}
        >
          <ActivitySection
            title={t('Buys, sells and dividends')}
            activity={activity}
            currencyCode={currency.code}
            money={money}
            accountNames={names}
            empty={t('None in the activity the broker sends.')}
          />
        </View>
      </View>
    </View>
  );
}
