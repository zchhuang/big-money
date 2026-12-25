import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { View } from '@actual-app/components/view';
import { useQuery } from '@tanstack/react-query';

import { useNavigate } from '#hooks/useNavigate';

import { ORDERS_PATH, PortfolioLink } from './PortfolioLink';
import { portfolioQueries, tradeOrderQueries } from './queries';
import { TradeOrdersList } from './TradeOrdersList';
import { TradeOrdersTable } from './TradeOrdersTable';

/**
 * The user's logged orders for one ticker, on its page. Nothing when there
 * are none, or the server keeps no trade log.
 */
export function SecurityOrders({ symbol }: { symbol: string }) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const navigate = useNavigate();
  const log = useQuery(tradeOrderQueries.list());
  const holdings = useQuery(portfolioQueries.holdings());
  if (log.data?.kind !== 'ready') return null;
  const orders = log.data.orders.filter(order => order.symbol === symbol);
  if (orders.length === 0) return null;
  const accountNames = new Map(
    (holdings.data?.kind === 'ready'
      ? holdings.data.portfolio.accounts
      : []
    ).map(account => [account.accountId, account.name]),
  );
  const OrdersView = isNarrowWidth ? TradeOrdersList : TradeOrdersTable;
  const label = t('Your {{symbol}} orders', { symbol });
  return (
    <View role="region" aria-label={label} style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <span style={{ fontWeight: 600 }}>
          <Trans>Your orders</Trans>
        </span>
        <span style={{ fontSize: 12 }}>
          <PortfolioLink to={ORDERS_PATH}>
            <Trans>Open the trade log</Trans>
          </PortfolioLink>
        </span>
      </View>
      <OrdersView
        label={label}
        orders={orders}
        accountNames={accountNames}
        isOneTicker
        onEdit={id =>
          void navigate(`${ORDERS_PATH}?${new URLSearchParams({ edit: id })}`)
        }
      />
    </View>
  );
}
