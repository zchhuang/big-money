import { useState } from 'react';
import { Dialog, DialogTrigger } from 'react-aria-components';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { SvgFavoriteStar } from '@actual-app/components/icons/v2';
import { Popover } from '@actual-app/components/popover';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { MarketInstrument } from '@actual-app/core/types/models';
import { useQuery } from '@tanstack/react-query';

import { PortfolioLink, WATCHLISTS_PATH } from './PortfolioLink';
import { watchlistQueries } from './queries';
import { useWatchlistChanges } from './useWatchlistChanges';
import { watchlistErrorText } from './watchlistErrorText';
import { WatchlistNameForm } from './WatchlistNameForm';

/**
 * A security's star: which of the user's watchlists it is on, and the way
 * to put it on one (or a first one) or take it off. Not shown where the
 * server keeps no watchlists.
 */
export function WatchlistStar({
  instrument,
}: {
  instrument: Pick<MarketInstrument, 'symbol' | 'assetType'>;
}) {
  const { t } = useTranslation();
  const lists = useQuery(watchlistQueries.list());
  const changes = useWatchlistChanges();
  const [isNaming, setIsNaming] = useState(false);
  if (lists.data?.kind !== 'ready') return null;
  const { watchlists } = lists.data;
  const on = watchlists.filter(list =>
    list.items.some(item => item.symbol === instrument.symbol),
  );
  const isOn = on.length > 0;

  async function toggle(listId: string) {
    const list = watchlists.find(entry => entry.id === listId);
    const item = list?.items.find(entry => entry.symbol === instrument.symbol);
    if (item) await changes.removeItem(item.id);
    else await changes.addItem(listId, instrument);
  }
  async function createWith(name: string) {
    setIsNaming(false);
    const id = await changes.createList(name);
    if (id) await changes.addItem(id, instrument);
  }

  return (
    <DialogTrigger>
      <Button
        variant="bare"
        aria-label={
          isOn
            ? t('On {{names}}. Change watchlists', {
                names: on.map(list => list.name).join(', '),
              })
            : t('Add to a watchlist')
        }
        style={{
          gap: 6,
          padding: '4px 8px',
          border: `1px solid ${theme.tableBorder}`,
          color: isOn ? theme.pageText : theme.pageTextSubdued,
        }}
      >
        <SvgFavoriteStar
          width={14}
          height={14}
          style={{
            color: isOn ? theme.pageText : 'transparent',
            stroke: isOn ? 'none' : theme.pageTextSubdued,
            strokeWidth: 2,
          }}
        />
        {isOn ? (
          on.length === 1 ? (
            on[0].name
          ) : (
            t('On {{count}} lists', { count: on.length })
          )
        ) : (
          <Trans>Watch</Trans>
        )}
      </Button>
      <Popover placement="bottom start" style={{ minWidth: 240 }}>
        <Dialog aria-label={t('Watchlists')}>
          <View style={{ padding: 8, gap: 4 }}>
            {watchlists.map(list => {
              const isIn = on.includes(list);
              return (
                <Button
                  key={list.id}
                  variant="bare"
                  aria-pressed={isIn}
                  onPress={() => void toggle(list.id)}
                  style={{ justifyContent: 'flex-start', gap: 8 }}
                >
                  <span aria-hidden="true" style={{ width: 14 }}>
                    {isIn ? '✓' : ''}
                  </span>
                  {list.name}
                </Button>
              );
            })}
            {isNaming ? (
              <WatchlistNameForm
                initial={watchlists.length === 0 ? t('Watchlist') : ''}
                submitLabel={t('Make and add')}
                onSubmit={name => void createWith(name)}
                onCancel={() => setIsNaming(false)}
              />
            ) : (
              <Button
                variant="bare"
                onPress={() => setIsNaming(true)}
                style={{
                  justifyContent: 'flex-start',
                  color: theme.pageTextSubdued,
                }}
              >
                <Trans>New list…</Trans>
              </Button>
            )}
            {changes.error && (
              <span role="alert" style={{ color: theme.errorText }}>
                {watchlistErrorText(t, changes.error)}
              </span>
            )}
            <View style={{ padding: '4px 8px', fontSize: 12 }}>
              <PortfolioLink to={WATCHLISTS_PATH}>
                <Trans>Open watchlists</Trans>
              </PortfolioLink>
            </View>
          </View>
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
