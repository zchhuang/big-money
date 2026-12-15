import { useEffect } from 'react';

import { listen } from '@actual-app/core/platform/client/connection';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { accountQueries } from '#accounts';
import { useSelector } from '#redux';

import { buildAccounts } from './buildAccounts';
import { wealthQueries, WealthSourcesError } from './queries';
import type { WealthAccount } from './wealthModel';
import type { WealthSources } from './wealthSources';

export type WealthState =
  | { kind: 'loading' }
  | { kind: 'failed'; retry: () => void }
  | {
      kind: 'ready';
      accounts: WealthAccount[];
      today: string;
      /** Null when the server could not say where the accounts come from. */
      sources: WealthSources | null;
      /** Why not, when that was a failure. */
      problem: string | null;
      retry: () => void;
    };

/** Every account of the budget with its class, balance and history. */
export function useWealth(): WealthState {
  const queryClient = useQueryClient();
  const accounts = useQuery(accountQueries.list());
  const ids = (accounts.data ?? []).map(account => account.id);
  const ledger = useQuery({
    ...wealthQueries.ledger(ids),
    enabled: !accounts.isPlaceholderData && !accounts.isPending,
    // A new account changes the key; the last figures stay meanwhile.
    placeholderData: previous => previous,
  });
  const sources = useQuery(wealthQueries.sources());
  const prefs = useSelector(state => state.prefs.synced);

  useEffect(
    () =>
      listen('sync-event', event => {
        if (event.type === 'applied') {
          void queryClient.invalidateQueries({ queryKey: wealthQueries.all() });
        }
      }),
    [queryClient],
  );

  const retry = () => {
    void queryClient.invalidateQueries({ queryKey: wealthQueries.all() });
  };
  if (accounts.isError || ledger.isError) return { kind: 'failed', retry };
  // What an account is depends on the server's answer, so wait for it
  // rather than move accounts between groups a moment later.
  if (!accounts.data || !ledger.data || sources.isPending) {
    return { kind: 'loading' };
  }
  const known = sources.data ?? null;
  return {
    kind: 'ready',
    accounts: buildAccounts({
      accounts: accounts.data,
      ledger: ledger.data,
      sources: known,
      choices: Object.fromEntries(
        ids.map(id => [id, prefs[`wealth-class-${id}`]]),
      ),
    }),
    today: ledger.data.today,
    sources: known,
    problem: !sources.isError
      ? null
      : sources.error instanceof WealthSourcesError
        ? sources.error.reason
        : 'internal',
    retry,
  };
}
