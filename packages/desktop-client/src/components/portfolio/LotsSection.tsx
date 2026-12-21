import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { PortfolioLot } from '@actual-app/core/types/models';

import { useLocale } from '#hooks/useLocale';

import { Amount } from './Amount';
import { figureTableClass } from './figureTable';
import { lotFigures, wholeMonths } from './lotRows';
import { formatPrice, formatQuantity } from './portfolioFigures';
import { Private } from './Private';
import type { MoneyFormat, PortfolioCurrency } from './usePortfolioMoney';

type LotsSectionProps = {
  lots: readonly PortfolioLot[];
  currency: PortfolioCurrency;
  /** The day of the prices: how long each lot was held is up to it. */
  day: string | null;
  money: MoneyFormat;
  names: ReadonlyMap<string, string>;
};

/** Each purchase still held, as the brokers report them. */
export function LotsSection({
  lots,
  currency,
  day,
  money,
  names,
}: LotsSectionProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const locale = useLocale();
  const dim = { color: theme.pageTextSubdued };

  function heldFor(purchasedOn: string) {
    if (day === null) return '';
    const months = wholeMonths(purchasedOn, day);
    if (months === 0) return t('under a month');
    return [
      months >= 12 && t('{{count}} y', { count: Math.floor(months / 12) }),
      months % 12 > 0 && t('{{count}} mo', { count: months % 12 }),
    ]
      .filter(Boolean)
      .join(' ');
  }
  const unknown = <span style={dim}>{t('unknown')}</span>;
  const rows = lots.map((lot, index) => {
    const figures = lotFigures([lot], currency);
    return {
      key: `${lot.accountId}:${index}`,
      bought:
        lot.purchasedOn === null ? (
          <span style={dim}>
            {lot.isDerived ? (
              <Trans>Before the trades read</Trans>
            ) : (
              <Trans>Dates not reported</Trans>
            )}
          </span>
        ) : (
          <span style={styles.tnum}>
            {monthUtils.format(lot.purchasedOn, 'MMM d, yyyy', locale)}{' '}
            <span style={dim}>{heldFor(lot.purchasedOn)}</span>
          </span>
        ),
      account: names.get(lot.accountId) ?? '',
      quantity: <Private>{formatQuantity(lot.quantity)}</Private>,
      costEach:
        figures.costEach && formatPrice(figures.costEach, currency.code),
      figures,
    };
  });
  const total = lots.length > 1 ? lotFigures(lots, currency) : null;
  const hasDerived = lots.some(({ isDerived }) => isDerived);
  const hasUnreported = lots.some(
    ({ isReported, isDerived }) => !isReported && !isDerived,
  );

  return (
    <View role="region" aria-label={t('Tax lots')} style={{ gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
        <Trans>Tax lots</Trans>
      </h2>
      {isNarrowWidth ? (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {rows.map(row => (
            <li
              key={row.key}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                padding: '10px 0',
                borderTop: `1px solid ${theme.tableBorder}`,
              }}
            >
              <View style={{ gap: 2 }}>
                {row.bought}
                <span style={{ ...styles.tnum, ...dim, fontSize: 12 }}>
                  {row.quantity}
                  {' @ '}
                  {row.costEach ?? t('unknown cost')}
                  {' · '}
                  {row.account}
                </span>
              </View>
              <View style={{ alignItems: 'flex-end', flexShrink: 0, gap: 2 }}>
                <Amount sum={row.figures.value} money={money} />
                <span style={{ fontSize: 12 }}>
                  <Amount sum={row.figures.gain} money={money} isChange />
                </span>
              </View>
            </li>
          ))}
          {total && (
            <li
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                padding: '10px 0',
                borderTop: `1px solid ${theme.tableBorder}`,
                fontWeight: 600,
              }}
            >
              <View style={{ gap: 2 }}>
                <Trans>Total</Trans>
                {total.quantity && (
                  <span style={{ ...styles.tnum, ...dim, fontSize: 12 }}>
                    <Private>{formatQuantity(total.quantity)}</Private>
                  </span>
                )}
              </View>
              <View style={{ alignItems: 'flex-end', flexShrink: 0, gap: 2 }}>
                <Amount sum={total.value} money={money} />
                <span style={{ fontSize: 12 }}>
                  <Amount sum={total.gain} money={money} isChange />
                </span>
              </View>
            </li>
          )}
        </ul>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className={figureTableClass} aria-label={t('Tax lots')}>
            <thead>
              <tr>
                <th scope="col">
                  <Trans>Bought</Trans>
                </th>
                <th scope="col" data-text="">
                  <Trans>Account</Trans>
                </th>
                <th scope="col">
                  <Trans>Quantity</Trans>
                </th>
                <th scope="col">
                  <Trans>Cost each</Trans>
                </th>
                <th scope="col">
                  <Trans>Cost</Trans>
                </th>
                <th scope="col">
                  <Trans>Value</Trans>
                </th>
                <th scope="col">
                  <Trans>Gain</Trans>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(
                ({ key, bought, account, quantity, costEach, figures }) => (
                  <tr key={key}>
                    <td>{bought}</td>
                    <td data-text="" style={dim}>
                      {account}
                    </td>
                    <td style={styles.tnum}>{quantity}</td>
                    <td style={styles.tnum}>{costEach ?? unknown}</td>
                    <td>
                      <Amount sum={figures.cost} money={money} />
                    </td>
                    <td>
                      <Amount sum={figures.value} money={money} />
                    </td>
                    <td>
                      <Amount sum={figures.gain} money={money} isChange />
                    </td>
                  </tr>
                ),
              )}
            </tbody>
            {total && (
              <tfoot>
                <tr>
                  <th scope="row">
                    <Trans>Total</Trans>
                  </th>
                  <td />
                  <td style={styles.tnum}>
                    {total.quantity && (
                      <Private>{formatQuantity(total.quantity)}</Private>
                    )}
                  </td>
                  <td style={styles.tnum}>
                    {total.costEach &&
                      formatPrice(total.costEach, currency.code)}
                  </td>
                  <td>
                    <Amount sum={total.cost} money={money} />
                  </td>
                  <td>
                    <Amount sum={total.value} money={money} />
                  </td>
                  <td>
                    <Amount sum={total.gain} money={money} isChange />
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      <span style={{ ...dim, fontSize: 12 }}>
        {hasDerived ? (
          <Trans>
            Where the broker sends no cost, lots are calculated from your
            trades, first in first out. Shares held before the trades read have
            no cost.
          </Trans>
        ) : hasUnreported ? (
          <Trans>
            As the broker reports them. One that sends no lots shows all its
            shares on one line.
          </Trans>
        ) : (
          <Trans>As the broker reports them.</Trans>
        )}
      </span>
    </View>
  );
}
