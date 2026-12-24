import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import type { TradeOrder } from '@actual-app/core/types/models';
import { css } from '@emotion/css';

import { PortfolioLink, securityPath } from './PortfolioLink';
import { Private } from './Private';
import { TradeOrderStatus } from './TradeOrderStatus';
import {
  pricingText,
  sideLabel,
  sizeText,
  timeInForceText,
} from './tradeOrderText';
import { useOrderDates } from './useOrderDates';

const tableClass = css({
  width: '100%',
  borderCollapse: 'separate',
  borderSpacing: 0,
  fontSize: 13,
  '& th, & td': {
    borderTop: `1px solid ${theme.tableBorder}`,
    padding: '8px 0 8px 14px',
    textAlign: 'left',
    whiteSpace: 'nowrap',
    fontWeight: 400,
    verticalAlign: 'baseline',
  },
  '& thead th': {
    borderTop: 0,
    color: theme.pageTextSubdued,
    fontSize: 12,
  },
  '& tr > :first-child': { paddingLeft: 0 },
  '& [data-figure]': { textAlign: 'right' },
  '& td[data-note]': {
    maxWidth: 240,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
});

export type TradeOrdersViewProps = {
  label: string;
  orders: readonly TradeOrder[];
  /** Account names by `accountId`; one not there is no longer linked. */
  accountNames: ReadonlyMap<string, string>;
  /** On a security's own page: no ticker, and no order number, to fit. */
  isOneTicker?: boolean;
  onEdit: (id: string) => void;
};

/** The trade log as a table: one order a row, newest logged first. */
export function TradeOrdersTable({
  label,
  orders,
  accountNames,
  isOneTicker = false,
  onEdit,
}: TradeOrdersViewProps) {
  const { t } = useTranslation();
  const { formatDay, formatTime } = useOrderDates();
  const none = <span style={{ color: theme.pageTextSubdued }}>—</span>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className={tableClass} aria-label={label}>
        <thead>
          <tr>
            <th scope="col">
              <Trans>Placed</Trans>
            </th>
            {!isOneTicker && (
              <th scope="col">
                <Trans>Ticker</Trans>
              </th>
            )}
            <th scope="col">
              <Trans>Side</Trans>
            </th>
            <th scope="col" data-figure>
              <Trans>How much</Trans>
            </th>
            <th scope="col">
              <Trans>Order</Trans>
            </th>
            <th scope="col">
              <Trans>Good for</Trans>
            </th>
            <th scope="col">
              <Trans>Account</Trans>
            </th>
            <th scope="col">
              <Trans>Status</Trans>
            </th>
            {!isOneTicker && (
              <th scope="col">
                <Trans>Order number</Trans>
              </th>
            )}
            <th scope="col">
              <Trans>Rationale</Trans>
            </th>
            <th scope="col">
              <span style={styles.visuallyHidden}>
                <Trans>Edit</Trans>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {orders.map(order => {
            const name = `${sideLabel(t, order.side)} ${order.symbol}`;
            return (
              <tr key={order.id} aria-label={name}>
                <td style={styles.tnum}>
                  {order.placedAt ? formatTime(order.placedAt) : none}
                </td>
                {!isOneTicker && (
                  <th scope="row" style={{ fontWeight: 600 }}>
                    <PortfolioLink to={securityPath(order.symbol)}>
                      {order.symbol}
                    </PortfolioLink>
                  </th>
                )}
                <td>{sideLabel(t, order.side)}</td>
                <td data-figure style={styles.tnum}>
                  <Private>{sizeText(t, order)}</Private>
                </td>
                <td style={styles.tnum}>{pricingText(t, order)}</td>
                <td>{timeInForceText(t, order, formatDay)}</td>
                <td>
                  {accountNames.get(order.accountId) ?? (
                    <span style={{ color: theme.pageTextSubdued }}>
                      <Trans>No longer linked</Trans>
                    </span>
                  )}
                </td>
                <td>
                  <TradeOrderStatus order={order} />
                </td>
                {!isOneTicker && (
                  <td style={styles.tnum}>{order.brokerOrderId ?? none}</td>
                )}
                <td
                  data-note
                  title={order.rationale ?? undefined}
                  style={isOneTicker ? { maxWidth: 160 } : undefined}
                >
                  {order.rationale ?? none}
                </td>
                <td>
                  <Button
                    variant="bare"
                    aria-label={t('Edit {{name}}', { name })}
                    onPress={() => onEdit(order.id)}
                    style={{ fontSize: 12, color: theme.pageTextSubdued }}
                  >
                    <Trans>Edit</Trans>
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
