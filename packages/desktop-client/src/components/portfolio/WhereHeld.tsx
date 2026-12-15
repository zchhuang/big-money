import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { Amount } from './Amount';
import { figureTableClass } from './figureTable';
import { totalOf } from './holdingRows';
import type { HoldingRow } from './holdingRows';
import { formatQuantity } from './portfolioFigures';
import { accountPath, PortfolioLink } from './PortfolioLink';
import type { MoneyFormat } from './usePortfolioMoney';

type WhereHeldProps = {
  /** One for each account, the largest first. */
  rows: readonly HoldingRow[];
  /** Dividends and interest it paid into cash; null with none on record. */
  earned: bigint | null;
  money: MoneyFormat;
  names: ReadonlyMap<string, string>;
};

/** Which accounts hold it, and what each part is worth. */
export function WhereHeld({ rows, earned, money, names }: WhereHeldProps) {
  const { t } = useTranslation();
  const total = totalOf(rows);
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
                    {row.quantity ? formatQuantity(row.quantity) : '—'}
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
                <td />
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
      {earned !== null && (
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>Dividends and interest on record:</Trans>{' '}
          <Amount sum={{ value: earned, missing: 0 }} money={money} isChange />
          {'. '}
          <Trans>The gain above leaves them out.</Trans>
        </span>
      )}
    </View>
  );
}
