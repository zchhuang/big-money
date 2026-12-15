import { Fragment } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { PortfolioMoney } from '@actual-app/core/types/models';

import { Amount } from './Amount';
import { figureTableClass } from './figureTable';
import { addQuantities, totalOf } from './holdingRows';
import type { HoldingRow } from './holdingRows';
import { formatQuantity } from './portfolioFigures';
import { accountPath, PortfolioLink } from './PortfolioLink';
import { Private } from './Private';
import type { MoneyFormat } from './usePortfolioMoney';

type WhereHeldProps = {
  /** One for each account, the largest first. */
  rows: readonly HoldingRow[];
  /** Dividends and interest it paid into cash, one for each currency. */
  earned: readonly PortfolioMoney[];
  money: MoneyFormat;
  names: ReadonlyMap<string, string>;
};

/** Which accounts hold it, and what each part is worth. */
export function WhereHeld({ rows, earned, money, names }: WhereHeldProps) {
  const { t } = useTranslation();
  const total = totalOf(rows);
  const quantities = rows.flatMap(({ quantity }) => quantity ?? []);
  // Shares owned and shares owed are not one number.
  const isOneSide = new Set(rows.map(({ isShort }) => isShort)).size === 1;
  return (
    <View role="region" aria-label={t('Where you hold it')} style={{ gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
        <Trans>Where you hold it</Trans>
      </h2>
      <div style={{ overflowX: 'auto' }}>
        <table className={figureTableClass} aria-label={t('Where you hold it')}>
          <thead>
            <tr>
              <th scope="col">
                <Trans>Account</Trans>
              </th>
              <th scope="col">
                <Trans>Quantity</Trans>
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
            {rows.map(row => {
              const [accountId] = row.accountIds;
              return (
                <tr key={row.key}>
                  <th scope="row">
                    <PortfolioLink to={accountPath(accountId)}>
                      {names.get(accountId) ?? ''}
                    </PortfolioLink>
                    {row.isShort && (
                      <span style={{ color: theme.pageTextSubdued }}>
                        {' '}
                        <Trans>(short)</Trans>
                      </span>
                    )}
                  </th>
                  <td style={styles.tnum}>
                    {row.quantity ? (
                      <Private>{formatQuantity(row.quantity)}</Private>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    <Amount sum={row.value} money={money} />
                  </td>
                  <td>
                    <Amount sum={row.gain} money={money} isChange />
                  </td>
                </tr>
              );
            })}
          </tbody>
          {rows.length > 1 && (
            <tfoot>
              <tr>
                <th scope="row">
                  <Trans>Total</Trans>
                </th>
                <td style={styles.tnum}>
                  {isOneSide && quantities.length > 0 && (
                    <Private>
                      {formatQuantity(addQuantities(quantities))}
                    </Private>
                  )}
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
      {earned.length > 0 && (
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>Dividends and interest on record:</Trans>{' '}
          {earned.map((amount, index) => (
            <Fragment key={`${amount.code}:${amount.scale}`}>
              {index > 0 && ', '}
              <Amount
                sum={{ value: BigInt(amount.minor), missing: 0 }}
                money={(_, options) => money(amount, options)}
                isChange
              />
            </Fragment>
          ))}
          {'. '}
          <Trans>The gain above leaves them out.</Trans>
        </span>
      )}
    </View>
  );
}
