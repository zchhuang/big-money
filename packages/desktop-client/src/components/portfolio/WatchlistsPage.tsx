import { useState } from 'react';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { useQuery } from '@tanstack/react-query';

import { MarketGapNote } from './MarketGapNote';
import { OptionTabs } from './OptionTabs';
import { PortfolioLoading } from './PortfolioLoading';
import { PortfolioNote } from './PortfolioNote';
import { PortfolioSubpage } from './PortfolioSubpage';
import { marketQueries, portfolioQueries, watchlistQueries } from './queries';
import { SecuritySearch } from './SecuritySearch';
import { useWatchlistChanges } from './useWatchlistChanges';
import { watchlistErrorText } from './watchlistErrorText';
import { WatchlistList } from './WatchlistList';
import { WatchlistNameForm } from './WatchlistNameForm';
import { nextSort, sortWatchlistRows, watchlistRows } from './watchlistRows';
import type { WatchlistSort } from './watchlistRows';
import { WatchlistTable } from './WatchlistTable';

type Editing = 'new' | 'rename' | 'remove' | null;

/**
 * Watchlists (W5): named lists of tickers, each a table of price, day
 * change, distance to the user's target, whether it is held and their note.
 * The lists are the user's, on the server; prices are market data and
 * "held" is matched to the holdings by ticker and kind on each visit.
 */
export function WatchlistsPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const [params, setParams] = useSearchParams();
  const [sort, setSort] = useState<WatchlistSort>({
    key: 'added',
    isDescending: false,
  });
  const [editingItem, setEditingItem] = useState<string | null>(null);
  const [editingList, setEditingList] = useState<Editing>(null);
  const changes = useWatchlistChanges();

  const lists = useQuery(watchlistQueries.list());
  const holdings = useQuery(portfolioQueries.holdings());
  const watchlists = lists.data?.kind === 'ready' ? lists.data.watchlists : [];
  const asked = params.get('list');
  const current =
    watchlists.find(list => list.id === asked) ?? watchlists[0] ?? null;
  const symbols = current?.items.map(item => item.symbol) ?? [];
  const quotes = useQuery({
    ...marketQueries.quotes(symbols),
    enabled: symbols.length > 0,
  });

  function select(id: string) {
    setEditingItem(null);
    setEditingList(null);
    setParams({ list: id }, { replace: true });
  }
  async function create(name: string) {
    const id = await changes.createList(name);
    if (id) select(id);
  }

  let body: ReactNode;
  if (lists.isPending) {
    body = <PortfolioLoading />;
  } else if (lists.isError) {
    body = (
      <PortfolioNote>
        <Trans>The server could not give your watchlists. Try again.</Trans>
      </PortfolioNote>
    );
  } else if (lists.data.kind === 'not-configured') {
    body = (
      <PortfolioNote>
        <Trans>
          Watchlists are kept sealed on your server, with its encryption key.
          This server has none set up.
        </Trans>
      </PortfolioNote>
    );
  } else if (lists.data.kind === 'unavailable') {
    body = (
      <PortfolioNote>
        <Trans>Watchlists are kept on your server. Sign in to see them.</Trans>
      </PortfolioNote>
    );
  } else if (!current) {
    body = (
      <View style={{ gap: 12, maxWidth: 560 }}>
        <span style={{ color: theme.pageTextSubdued }}>
          <Trans>
            Keep tickers you are watching in named lists, with a target price
            and a note on each.
          </Trans>
        </span>
        <WatchlistNameForm
          initial={t('Watchlist')}
          submitLabel={t('Make a list')}
          onSubmit={name => void create(name)}
        />
      </View>
    );
  } else {
    const positions =
      holdings.data?.kind === 'ready' ? holdings.data.portfolio.positions : [];
    const prices =
      quotes.data?.kind === 'ready' ? quotes.data.quotes : new Map();
    const rows = sortWatchlistRows(
      watchlistRows(current.items, prices, positions),
      sort,
    );
    const inList = new Set(symbols);
    const ListView = isNarrowWidth ? WatchlistList : WatchlistTable;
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
          <View style={{ overflowX: 'auto', maxWidth: '100%' }}>
            <OptionTabs
              label={t('Watchlists')}
              value={current.id}
              onChange={select}
              options={watchlists.map(list => ({
                value: list.id,
                label: list.name,
              }))}
            />
          </View>
          <Button
            variant="bare"
            onPress={() => setEditingList('new')}
            style={{ color: theme.pageTextSubdued }}
          >
            <Trans>New list</Trans>
          </Button>
          <Button
            variant="bare"
            onPress={() => setEditingList('rename')}
            style={{ color: theme.pageTextSubdued }}
          >
            <Trans>Rename</Trans>
          </Button>
          <Button
            variant="bare"
            onPress={() => setEditingList('remove')}
            style={{ color: theme.pageTextSubdued }}
          >
            <Trans>Remove list</Trans>
          </Button>
        </View>
        {editingList === 'new' && (
          <WatchlistNameForm
            initial=""
            submitLabel={t('Make a list')}
            onSubmit={name => {
              setEditingList(null);
              void create(name);
            }}
            onCancel={() => setEditingList(null)}
          />
        )}
        {editingList === 'rename' && (
          <WatchlistNameForm
            key={current.id}
            initial={current.name}
            submitLabel={t('Rename')}
            onSubmit={name => {
              setEditingList(null);
              void changes.renameList(current.id, name);
            }}
            onCancel={() => setEditingList(null)}
          />
        )}
        {editingList === 'remove' && (
          <View
            role="alertdialog"
            aria-label={t('Remove list')}
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>
              {t('Remove {{name}} and its {{count}} tickers?', {
                name: current.name,
                count: current.items.length,
              })}
            </span>
            <Button
              variant="primary"
              onPress={() => {
                setEditingList(null);
                setParams({}, { replace: true });
                void changes.removeList(current.id);
              }}
            >
              <Trans>Remove</Trans>
            </Button>
            <Button onPress={() => setEditingList(null)}>
              <Trans>Cancel</Trans>
            </Button>
          </View>
        )}
        {changes.error && (
          <span role="alert" style={{ color: theme.errorText }}>
            {watchlistErrorText(t, changes.error)}
          </span>
        )}
        <SecuritySearch
          label={t('Add a ticker to {{name}}', { name: current.name })}
          placeholder={t('Add a stock, ETF or fund by ticker or name')}
          pickedLabel={instrument =>
            inList.has(instrument.symbol) ? t('In this list') : null
          }
          onPick={instrument => void changes.addItem(current.id, instrument)}
        />
        {quotes.data?.kind === 'none' && (
          <MarketGapNote
            reason={quotes.data.reason}
            symbol={symbols.join(', ')}
          />
        )}
        {rows.length === 0 ? (
          <span style={{ color: theme.pageTextSubdued }}>
            <Trans>
              Nothing on this list yet. Add a ticker above, or star one on its
              own page.
            </Trans>
          </span>
        ) : (
          <ListView
            name={current.name}
            rows={rows}
            sort={sort}
            onSort={key => setSort(nextSort(sort, key))}
            editingId={editingItem}
            onEdit={setEditingItem}
            onSave={(id, change) => {
              setEditingItem(null);
              void changes.changeItem(id, change);
            }}
            onRemove={id => {
              setEditingItem(null);
              void changes.removeItem(id);
            }}
          />
        )}
      </View>
    );
  }

  return <PortfolioSubpage title={t('Watchlists')}>{body}</PortfolioSubpage>;
}
