import { useState } from 'react';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  MarketInstrument,
  WatchlistItemChange,
} from '@actual-app/core/types/models';
import { useQueryClient } from '@tanstack/react-query';

import { watchlistQueries } from './queries';

type Result<T> = { data: T } | { error: string };

/**
 * Changes to the user's watchlists. Each reads the lists again after, so
 * the page shows what the server kept; a refusal's reason is kept to show.
 */
export function useWatchlistChanges() {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  async function run<T>(work: Promise<Result<T>>): Promise<T | null> {
    const result = await work;
    await queryClient.invalidateQueries({ queryKey: watchlistQueries.all() });
    if ('error' in result) {
      setError(result.error);
      return null;
    }
    setError(null);
    return result.data;
  }

  return {
    error,
    clearError: () => setError(null),
    createList: async (name: string) =>
      (await run(send('watchlist-save', { name })))?.id ?? null,
    renameList: (id: string, name: string) =>
      run(send('watchlist-save', { id, name })),
    removeList: (id: string) => run(send('watchlist-remove', { id })),
    addItem: (
      watchlistId: string,
      instrument: Pick<MarketInstrument, 'symbol' | 'assetType'>,
    ) =>
      run(
        send('watchlist-item-add', {
          watchlistId,
          symbol: instrument.symbol,
          assetType: instrument.assetType,
        }),
      ),
    changeItem: (id: string, change: WatchlistItemChange) =>
      run(send('watchlist-item-change', { id, change })),
    removeItem: (id: string) => run(send('watchlist-item-remove', { id })),
  };
}
