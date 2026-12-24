import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { PortfolioHoldings } from '@actual-app/core/types/models';

import { applyOrder } from '#components/reorder/savedOrder';
import { useSavedOrder } from '#components/reorder/useSavedOrder';
import { useWideLayout } from '#hooks/useWideLayout';

import { AccountsPanel } from './AccountsPanel';
import { holdingRows, latestPriceDay, totalOf } from './holdingRows';
import { HoldingsSection } from './HoldingsSection';
import { attentionLine, bySize } from './portfolioFigures';
import { PortfolioSummary } from './PortfolioSummary';
import { usePortfolioMoney } from './usePortfolioMoney';
import type { PortfolioCurrency } from './usePortfolioMoney';
import { ValueHistory } from './ValueHistory';

type CurrencyPortfolioProps = {
  portfolio: PortfolioHoldings;
  currency: PortfolioCurrency;
  /** Others are on the page: this one names itself. */
  isOneOfSeveral: boolean;
};

/** Everything held in one currency. Amounts of two are never added up. */
export function CurrencyPortfolio({
  portfolio,
  currency,
  isOneOfSeveral,
}: CurrencyPortfolioProps) {
  const { t } = useTranslation();
  const { atLeastMediumWidth, isNarrowWidth } = useResponsive();
  const { isExtraWide } = useWideLayout();
  const money = usePortfolioMoney(
    currency,
    isOneOfSeveral ? null : currency.code,
  );
  const { code } = currency;
  const isOurs = (entry: { currency: PortfolioCurrency }) =>
    entry.currency.code === code && entry.currency.scale === currency.scale;

  const [accountOrder] = useSavedOrder('portfolio-account-order');
  const accounts = applyOrder(
    portfolio.accounts.filter(isOurs).sort(bySize),
    entry => entry.accountId,
    accountOrder,
  );
  const ids = new Set(accounts.map(({ accountId }) => accountId));
  const positions = portfolio.positions.filter(({ accountId }) =>
    ids.has(accountId),
  );
  // None of the accounts has holdings yet: there is nothing to add up.
  const totals = portfolio.totals.find(isOurs);
  const points = portfolio.history.find(isOurs)?.points ?? [];
  const day = latestPriceDay(positions);
  const figures = totalOf(
    holdingRows(
      positions,
      { search: '', accountId: null, kind: null },
      'combined',
      day,
      currency,
    ),
  );
  const attention = totals && attentionLine(t, totals);

  const panel = (
    <AccountsPanel
      accounts={accounts}
      total={totals?.total ?? null}
      money={money}
    />
  );
  return (
    <View
      style={{
        display: 'grid',
        // The whole table beside the chart, once its columns all fit.
        gridTemplateColumns:
          isExtraWide && totals
            ? 'minmax(0, 4fr) minmax(0, 5fr)'
            : 'minmax(0, 1fr)',
        alignItems: 'start',
        gap: isExtraWide ? 32 : 20,
      }}
    >
      <View
        style={{
          flexDirection: atLeastMediumWidth ? 'row' : 'column',
          alignItems: atLeastMediumWidth ? 'flex-start' : 'stretch',
          gap: 20,
        }}
      >
        {totals && (
          <View
            style={{
              flex: atLeastMediumWidth ? 1 : undefined,
              minWidth: 0,
              gap: 14,
            }}
          >
            <PortfolioSummary
              label={
                isOneOfSeveral
                  ? t('Portfolio in {{code}}', { code })
                  : t('Portfolio')
              }
              valueLabel={
                isOneOfSeveral
                  ? t('Portfolio value ({{code}})', { code })
                  : t('Portfolio value')
              }
              totals={totals}
              unread={
                accounts.filter(({ state }) => state === 'no-holdings').length
              }
              figures={figures}
              day={day}
              money={money}
            />
            {attention && (
              <span
                role="status"
                style={{ fontSize: 12, color: theme.warningText }}
              >
                {attention}
              </span>
            )}
            <ValueHistory
              points={points}
              positions={positions}
              currency={currency}
              money={money}
            />
          </View>
        )}
        {!isNarrowWidth && (
          <View style={{ width: atLeastMediumWidth ? 290 : undefined }}>
            {panel}
          </View>
        )}
      </View>
      {totals && (
        <HoldingsSection
          title={
            isOneOfSeveral
              ? t('Every holding in {{code}}', { code })
              : t('Every holding')
          }
          positions={positions}
          accounts={accounts.filter(({ state }) => state === 'valued')}
          currency={currency}
          whole={totals.total && BigInt(totals.total.minor)}
          day={day}
          money={money}
        />
      )}
      {isNarrowWidth && panel}
    </View>
  );
}
