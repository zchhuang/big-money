import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { PortfolioLink, securityPath } from './PortfolioLink';
import { Private } from './Private';
import type { TradeOrdersViewProps } from './TradeOrdersTable';
import { TradeOrderStatus } from './TradeOrderStatus';
import {
  pricingText,
  sideLabel,
  sizeText,
  timeInForceText,
} from './tradeOrderText';
import { useOrderDates } from './useOrderDates';

/**
 * The trade log on a phone: two lines an order. What and how much, and its
 * status, first; the price, how long it is good for, the account and when
 * it was placed under it.
 */
export function TradeOrdersList({
  label,
  orders,
  accountNames,
  isOneTicker = false,
  onEdit,
}: TradeOrdersViewProps) {
  const { t } = useTranslation();
  const { formatDay, formatTime } = useOrderDates();
  const dim = { color: theme.pageTextSubdued, fontSize: 12 };
  return (
    <ul aria-label={label} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {orders.map(order => {
        const name = `${sideLabel(t, order.side)} ${order.symbol}`;
        const second = [
          pricingText(t, order),
          timeInForceText(t, order, formatDay),
          accountNames.get(order.accountId) ?? t('No longer linked'),
          order.placedAt ? formatTime(order.placedAt) : null,
        ].filter(Boolean);
        return (
          <li
            key={order.id}
            aria-label={name}
            style={{
              borderTop: `1px solid ${theme.tableBorder}`,
              padding: '8px 0',
            }}
          >
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'baseline',
                    gap: 8,
                  }}
                >
                  <span style={{ flex: 1, minWidth: 0 }}>
                    {sideLabel(t, order.side)}{' '}
                    {isOneTicker ? (
                      order.symbol
                    ) : (
                      <span style={{ fontWeight: 600 }}>
                        <PortfolioLink to={securityPath(order.symbol)}>
                          {order.symbol}
                        </PortfolioLink>
                      </span>
                    )}{' '}
                    <span style={styles.tnum}>
                      <Private>{sizeText(t, order)}</Private>
                    </span>
                  </span>
                  <span style={{ fontSize: 12 }}>
                    <TradeOrderStatus order={order} />
                  </span>
                </View>
                <span
                  style={{
                    ...dim,
                    ...styles.tnum,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {second.join(' · ')}
                </span>
              </View>
              <Button
                variant="bare"
                aria-label={t('Edit {{name}}', { name })}
                onPress={() => onEdit(order.id)}
                style={{ minHeight: 44, minWidth: 44, ...dim }}
              >
                <Trans>Edit</Trans>
              </Button>
            </View>
          </li>
        );
      })}
    </ul>
  );
}
