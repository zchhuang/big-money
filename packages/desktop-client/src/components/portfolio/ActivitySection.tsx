import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type { PortfolioActivity } from '@actual-app/core/types/models';
import { css } from '@emotion/css';

import { useLocale } from '#hooks/useLocale';
import { useWideLayout } from '#hooks/useWideLayout';

import { activityLabel, isEarned } from './activityLabel';
import { Amount } from './Amount';
import { formatPrice, formatQuantity } from './portfolioFigures';
import { Private } from './Private';
import type { MoneyFormat } from './usePortfolioMoney';

const tableClass = css({
  width: '100%',
  borderCollapse: 'separate',
  borderSpacing: 0,
  fontSize: 13,
  '& th, & td': {
    borderTop: `1px solid ${theme.tableBorder}`,
    padding: '8px 14px 8px 0',
    textAlign: 'left',
    whiteSpace: 'nowrap',
    fontWeight: 400,
  },
  '& thead th': { borderTop: 0, color: theme.pageTextSubdued, fontSize: 12 },
  '& [data-number]': { textAlign: 'right' },
  '& tr > :last-child': { paddingRight: 0 },
});

const FIRST_SHOWN = 8;

type ActivitySectionProps = {
  title: string;
  activity: readonly PortfolioActivity[];
  /** A price in another currency names it. */
  currencyCode: string;
  /** Each amount in its own currency's format. */
  money: MoneyFormat;
  /** Says what no activity means here. */
  empty: string;
  /** For one holding: names each record's account, in place of the holding. */
  accountNames?: ReadonlyMap<string, string>;
};

/** Trades, deposits and dividends, the newest first. */
export function ActivitySection({
  title,
  activity,
  currencyCode,
  money,
  empty,
  accountNames,
}: ActivitySectionProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const { isWide } = useWideLayout();
  const locale = useLocale();
  const [isWhole, setIsWhole] = useState(false);

  const shown = isWhole ? activity : activity.slice(0, FIRST_SHOWN);
  const latestYear = activity.at(0)?.date.slice(0, 4);
  const rows = shown.map(record => {
    const { quantity, price, amount, date, isCash } = record;
    const isMoved = quantity.units !== '0' && !isCash;
    const size = { ...quantity, units: quantity.units.replace('-', '') };
    // "Buy" and "Sell" say which way the shares went; nothing else does.
    const isTrade = record.type === 'buy' || record.type === 'sell';
    const direction = isTrade ? '' : quantity.units.startsWith('-') ? '−' : '+';
    return {
      id: record.id,
      date: monthUtils.format(
        date,
        date.startsWith(latestYear ?? '') ? 'MMM d' : 'MMM d, yyyy',
        locale,
      ),
      what: activityLabel(t, record),
      where: accountNames
        ? (accountNames.get(record.accountId) ?? '')
        : isCash
          ? t('Cash')
          : (record.ticker ?? record.name ?? ''),
      quantity: isMoved && (
        <Private>{`${direction}${formatQuantity(size)}`}</Private>
      ),
      // Plaid sends 0 for a price it does not know.
      price:
        isMoved && price && price.units !== '0'
          ? formatPrice(price, currencyCode)
          : '',
      cash:
        // Shares that moved with no cash: nothing was paid.
        amount.minor === '0' ? (
          <span style={{ color: theme.pageTextSubdued }}>—</span>
        ) : isEarned(record) ? (
          <Amount
            sum={{ value: BigInt(amount.minor), missing: 0 }}
            money={(_, options) => money(amount, options)}
            isChange
          />
        ) : (
          <Amount
            sum={{ value: BigInt(amount.minor), missing: 0 }}
            money={() => money(amount, { signed: true })}
          />
        ),
    };
  });

  return (
    <View role="region" aria-label={title} style={{ gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{title}</h2>
      {rows.length === 0 ? (
        <span style={{ color: theme.pageTextSubdued }}>{empty}</span>
      ) : isNarrowWidth ? (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {rows.map(row => (
            <li
              key={row.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 12,
                padding: '10px 0',
                borderTop: `1px solid ${theme.tableBorder}`,
              }}
            >
              <View style={{ gap: 2 }}>
                <span style={styles.tnum}>
                  {row.what} {row.quantity} {!accountNames && row.where}
                </span>
                <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
                  {accountNames ? `${row.date} · ${row.where}` : row.date}
                </span>
              </View>
              {row.cash}
            </li>
          ))}
        </ul>
      ) : (
        <table
          className={tableClass}
          // On a wide window the column it is in keeps it short enough.
          style={{ maxWidth: isWide ? undefined : 820 }}
          aria-label={title}
        >
          <thead>
            <tr>
              <th scope="col">
                <Trans>Date</Trans>
              </th>
              <th scope="col">
                <Trans>What</Trans>
              </th>
              <th scope="col">
                {accountNames ? <Trans>Account</Trans> : <Trans>Holding</Trans>}
              </th>
              <th scope="col" data-number="">
                <Trans>Quantity</Trans>
              </th>
              <th scope="col" data-number="">
                <Trans>Price</Trans>
              </th>
              <th scope="col" data-number="">
                <Trans>Cash</Trans>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.id}>
                <td style={{ ...styles.tnum, color: theme.pageTextSubdued }}>
                  {row.date}
                </td>
                <td>{row.what}</td>
                <td>{row.where}</td>
                <td data-number="" style={styles.tnum}>
                  {row.quantity}
                </td>
                <td data-number="" style={styles.tnum}>
                  {row.price}
                </td>
                <td data-number="">{row.cash}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {activity.length > FIRST_SHOWN && (
        <Button
          onPress={() => setIsWhole(!isWhole)}
          style={{
            alignSelf: 'flex-start',
            minHeight: isNarrowWidth ? 44 : undefined,
          }}
        >
          {isWhole
            ? t('Show less')
            : t('Show all {{count}}', { count: activity.length })}
        </Button>
      )}
    </View>
  );
}
