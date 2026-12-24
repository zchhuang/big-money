import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type {
  PortfolioAccountDetail,
  PortfolioMoney,
} from '@actual-app/core/types/models';

import { useWideLayout } from '#hooks/useWideLayout';

import { ActivitySection } from './ActivitySection';
import { AddsUpPanel } from './AddsUpPanel';
import { FreshnessPanel } from './FreshnessPanel';
import { holdingRows, latestPriceDay, percentOf, totalOf } from './holdingRows';
import { HoldingsSection } from './HoldingsSection';
import { PortfolioNote } from './PortfolioNote';
import { PortfolioSummary } from './PortfolioSummary';
import { usePortfolioMoney } from './usePortfolioMoney';
import { ValueHistory } from './ValueHistory';

type AccountContentProps = {
  detail: PortfolioAccountDetail;
  /** The portfolio's value in this currency; null until it is known. */
  portfolioTotal: PortfolioMoney | null;
  /** Something in the portfolio has no value, so the total leaves it out. */
  isPortfolioPartial: boolean;
  /** Every account is in this currency, so its figures need no code. */
  isOnlyCurrency: boolean;
};

/** One account: what it holds, whether that adds up, and what happened. */
export function AccountContent({
  detail,
  portfolioTotal,
  isPortfolioPartial,
  isOnlyCurrency,
}: AccountContentProps) {
  const { t } = useTranslation();
  const { atLeastMediumWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const { account, activity, activityThrough } = detail;
  const { accountId, currency, total } = account;
  const money = usePortfolioMoney(
    currency,
    isOnlyCurrency ? currency.code : null,
  );

  const positions = detail.holdings.map(holding => ({
    ...holding,
    accountId,
  }));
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
  const whole = total && BigInt(total.minor);

  return (
    <View style={{ gap: 20 }}>
      <View
        style={{
          flexDirection: atLeastMediumWidth ? 'row' : 'column',
          alignItems: atLeastMediumWidth ? 'flex-start' : 'stretch',
          gap: 20,
        }}
      >
        <View
          style={{
            flex: atLeastMediumWidth ? 1 : undefined,
            minWidth: 0,
            gap: 14,
          }}
        >
          {account.state === 'no-holdings' ? (
            <PortfolioNote>
              {t("The broker has not sent this account's holdings yet.")}
            </PortfolioNote>
          ) : (
            <>
              <PortfolioSummary
                label={account.name}
                valueLabel={t('Value')}
                totals={account}
                unread={0}
                figures={figures}
                day={day}
                money={money}
                shareOfPortfolio={percentOf(
                  whole,
                  portfolioTotal && BigInt(portfolioTotal.minor),
                )}
                isSharePartial={isPortfolioPartial || account.unknownValues > 0}
              />
              <ValueHistory
                // An account's own value has no accounts joining it.
                points={detail.history.map(point => ({
                  ...point,
                  started: { ...currency, minor: '0' },
                }))}
                positions={positions}
                currency={currency}
                money={money}
              />
            </>
          )}
        </View>
        <View style={{ width: atLeastMediumWidth ? 320 : undefined, gap: 14 }}>
          <AddsUpPanel account={account} money={money} />
          <FreshnessPanel account={account} activityThrough={activityThrough} />
        </View>
      </View>
      <View
        style={{
          display: 'grid',
          gridTemplateColumns:
            isWide && account.state === 'valued'
              ? 'minmax(0, 2fr) minmax(0, 1fr)'
              : 'minmax(0, 1fr)',
          alignItems: 'start',
          gap: isWide ? 32 : 20,
        }}
      >
        {account.state === 'valued' && (
          <HoldingsSection
            title={t('Holdings and cash')}
            positions={positions}
            accounts={[account]}
            currency={currency}
            whole={whole}
            day={day}
            money={money}
            note={t('Share is of this account.')}
          />
        )}
        <View style={{ gap: 20 }}>
          <ActivitySection
            title={t('Recent activity')}
            activity={activity}
            currencyCode={currency.code}
            money={money}
            empty={
              activityThrough === null
                ? t('No activity has been read from this account yet.')
                : t('No activity in the dates the broker sends.')
            }
          />
          {activity.length > 0 && activityThrough !== null && (
            <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              <Trans>Brokers send about two years of activity.</Trans>
            </span>
          )}
        </View>
      </View>
    </View>
  );
}
