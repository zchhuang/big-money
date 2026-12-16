import { createContext, useContext } from 'react';

import type { WealthState } from '#components/wealth/useWealth';

/**
 * What Wealth knows of every account, read once for the account list and the
 * page beside it, so both show the same figures. Null outside those pages.
 */
export const AccountsWealthContext = createContext<WealthState | null>(null);

export function useAccountsWealth(): WealthState | null {
  return useContext(AccountsWealthContext);
}
