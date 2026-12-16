import { useEffect } from 'react';

import { listen } from '@actual-app/core/platform/client/connection';
import { buildAccounts } from '@actual-app/core/shared/wealth/buildAccounts';
import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';
import type { WealthSources } from '@actual-app/core/shared/wealth/wealthSources';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isEqual } from 'es-toolkit/compat';

import { accountQueries } from '#accounts';
import { useSelector } from '#redux';

import { wealthQueries } from './queries';

export type WealthState =
  | { kind: 'loading' }
  | { kind: 'failed'; retry: () => void }
  | {
      kind: 'ready';
      accounts: WealthAccount[];
      today: string;
      sources: WealthSources;
      retry: () => void;
    };

type Built = {
  input: Parameters<typeof buildAccounts>[0];
  accounts: WealthAccount[];
};
let lastBuilt: Built | null = null;

// A long history takes a while to go through, so a page that opens again on
// the same readings takes what the last one built.
function buildOnce(input: Built['input']): WealthAccount[] {
  const last = lastBuilt?.input;
  if (
    lastBuilt === null ||
    last?.accounts !== input.accounts ||
    last.ledger !== input.ledger ||
    last.sources !== input.sources ||
    !isEqual(last.choices, input.choices)
  ) {
    lastBuilt = { input, accounts: buildAccounts(input) };
  }
  return lastBuilt.accounts;
}

// Long enough for the rows of an account page to be asked for, and read.
export const AFTER_ROWS = 400;

/**
 * Every account of the budget with its class, balance and history.
 *
 * Adding up a long history keeps the budget's engine busy. With `isSecondary`
 * the last figures stay a moment while the page reads what it is about. Without
 * `isAsked` nothing is added up yet.
 */
export function useWealth({
  isSecondary = false,
  isAsked = true,
} = {}): WealthState {
  const queryClient = useQueryClient();
  const accounts = useQuery(accountQueries.list());
  const ids = (accounts.data ?? []).map(account => account.id);
  const ledger = useQuery({
    ...wealthQueries.ledger(ids),
    enabled: isAsked && !accounts.isPlaceholderData && !accounts.isPending,
    // A new account changes the key; the last figures stay meanwhile.
    placeholderData: previous => previous,
    refetchOnMount: !isSecondary,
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

  useEffect(() => {
    if (!isSecondary) return;
    const timer = setTimeout(() => {
      void queryClient.invalidateQueries({
        queryKey: wealthQueries.ledgers(),
        // One that is being read for the first time is as new.
        predicate: query => query.state.fetchStatus === 'idle',
      });
    }, AFTER_ROWS);
    return () => clearTimeout(timer);
  }, [isSecondary, queryClient]);

  const retry = () => {
    void queryClient.invalidateQueries({ queryKey: wealthQueries.all() });
  };
  if (accounts.isError || ledger.isError) return { kind: 'failed', retry };
  // What an account is depends on the server's answers, so wait for them
  // rather than move accounts between groups a moment later.
  if (!accounts.data || !ledger.data || !sources.data) {
    return { kind: 'loading' };
  }
  return {
    kind: 'ready',
    accounts: buildOnce({
      accounts: accounts.data,
      ledger: ledger.data,
      sources: sources.data,
      choices: Object.fromEntries(
        ids.map(id => [id, prefs[`wealth-class-${id}`]]),
      ),
    }),
    today: ledger.data.today,
    sources: sources.data,
    retry,
  };
}
