import { useState } from 'react';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { MarketAssetType } from '@actual-app/core/types/models';
import { useQuery } from '@tanstack/react-query';

import { OptionTabs } from './OptionTabs';
import { PortfolioLoading } from './PortfolioLoading';
import { PortfolioNote } from './PortfolioNote';
import { PortfolioSubpage } from './PortfolioSubpage';
import { portfolioQueries, tradeOrderQueries } from './queries';
import {
  draftOfFields,
  fieldsOfOrder,
  isOpenOrder,
  newOrderFields,
} from './tradeOrderFields';
import { TradeOrderForm } from './TradeOrderForm';
import { TradeOrdersList } from './TradeOrdersList';
import { TradeOrdersTable } from './TradeOrdersTable';
import { tradeOrderErrorText } from './tradeOrderText';
import { useTradeOrderChanges } from './useTradeOrderChanges';

type Shown = 'open' | 'closed' | 'all';

const ASSET_TYPES: readonly MarketAssetType[] = ['stock', 'etf', 'mutual-fund'];

/**
 * The trade log (W5): orders the user placed, or plans to place, at their
 * broker, logged by hand. Big Money never places one. `?plan=VTI` opens a
 * new order for a ticker (with `kind` and the watchlist item it came
 * `from`), `?edit=<id>` an order to change.
 */
export function TradeOrdersPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const [params, setParams] = useSearchParams();
  const [shown, setShown] = useState<Shown>('open');
  const changes = useTradeOrderChanges();

  const log = useQuery(tradeOrderQueries.list());
  const holdings = useQuery(portfolioQueries.holdings());
  const portfolio =
    holdings.data?.kind === 'ready' ? holdings.data.portfolio : null;
  const accounts = (portfolio?.accounts ?? []).map(account => ({
    id: account.accountId,
    name: account.name,
  }));
  const accountNames = new Map(accounts.map(entry => [entry.id, entry.name]));
  const orders = log.data?.kind === 'ready' ? log.data.orders : [];

  const plan = params.get('plan');
  const editId = params.get('edit');
  const editing = editId
    ? (orders.find(order => order.id === editId) ?? null)
    : null;
  const isPlanning = plan !== null;

  function close() {
    changes.clearError();
    setParams({}, { replace: true });
  }
  function startPlan() {
    changes.clearError();
    setParams({ plan: '' }, { replace: true });
  }

  let form: ReactNode = null;
  if (log.data?.kind === 'ready' && (isPlanning || editing)) {
    const symbol = (plan ?? '').toUpperCase();
    const kind = params.get('kind');
    // The account that holds the ticker, else the first.
    const holder = portfolio?.positions.find(
      position => symbol !== '' && position.ticker?.toUpperCase() === symbol,
    );
    const initial = editing
      ? fieldsOfOrder(editing)
      : newOrderFields({
          accountId: holder?.accountId ?? accounts[0]?.id ?? '',
          symbol,
          assetType: ASSET_TYPES.find(type => type === kind) ?? null,
          watchlistItemId: params.get('from'),
        });
    form = (
      <TradeOrderForm
        key={editing ? editing.id : `plan:${symbol}`}
        initial={initial}
        accounts={accounts}
        isNew={!editing}
        error={changes.error ? tradeOrderErrorText(t, changes.error) : null}
        onCancel={close}
        onSave={fields => {
          void changes
            .save(editing?.id ?? null, draftOfFields(fields))
            .then(id => {
              if (id) setParams({}, { replace: true });
            });
        }}
        onRemove={
          editing
            ? () => {
                void changes.remove(editing.id).then(close);
              }
            : undefined
        }
      />
    );
  }

  let body: ReactNode;
  if (log.isPending) {
    body = <PortfolioLoading />;
  } else if (log.isError) {
    body = (
      <PortfolioNote>
        <Trans>The server could not give your trade log. Try again.</Trans>
      </PortfolioNote>
    );
  } else if (log.data.kind === 'not-configured') {
    body = (
      <PortfolioNote>
        <Trans>
          The trade log is kept sealed on your server, with its encryption key.
          This server has none set up.
        </Trans>
      </PortfolioNote>
    );
  } else if (log.data.kind === 'unavailable') {
    body = (
      <PortfolioNote>
        <Trans>The trade log is kept on your server. Sign in to see it.</Trans>
      </PortfolioNote>
    );
  } else {
    const listed = orders.filter(order =>
      shown === 'all'
        ? true
        : shown === 'open'
          ? isOpenOrder(order)
          : !isOpenOrder(order),
    );
    const OrdersView = isNarrowWidth ? TradeOrdersList : TradeOrdersTable;
    body = (
      <View style={{ gap: 16 }}>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <OptionTabs
            label={t('Orders to show')}
            value={shown}
            onChange={setShown}
            options={[
              { value: 'open', label: t('Open') },
              { value: 'closed', label: t('Done') },
              { value: 'all', label: t('All') },
            ]}
          />
          {!form && (
            <Button onPress={startPlan}>
              <Trans>Plan an order</Trans>
            </Button>
          )}
        </View>
        {form}
        {editId && !editing && (
          <span role="alert" style={{ color: theme.pageTextSubdued }}>
            <Trans>That order is no longer in the log.</Trans>
          </span>
        )}
        {orders.length === 0 ? (
          <span style={{ color: theme.pageTextSubdued, maxWidth: 560 }}>
            <Trans>
              Log the orders you place at your broker, with why you placed them.
              Plan one here, or from a watchlist or a security's page.
            </Trans>
          </span>
        ) : listed.length === 0 ? (
          <span style={{ color: theme.pageTextSubdued }}>
            {shown === 'open' ? (
              <Trans>No open orders.</Trans>
            ) : (
              <Trans>No finished orders.</Trans>
            )}
          </span>
        ) : (
          <OrdersView
            label={t('Orders')}
            orders={listed}
            accountNames={accountNames}
            onEdit={id => {
              changes.clearError();
              setParams({ edit: id }, { replace: true });
            }}
          />
        )}
      </View>
    );
  }

  return <PortfolioSubpage title={t('Orders')}>{body}</PortfolioSubpage>;
}
