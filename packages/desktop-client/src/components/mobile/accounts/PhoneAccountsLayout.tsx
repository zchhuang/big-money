import { Outlet, useLocation } from 'react-router';

import { AccountsWealthContext } from '#components/accounts/list/accountsWealth';
import { useWealth } from '#components/wealth/useWealth';

/** Gives both tabs of Accounts the figures of Wealth. */
export function PhoneAccountsLayout() {
  const isList = useLocation().pathname === '/accounts';
  const wealth = useWealth({ isSecondary: !isList });
  return (
    <AccountsWealthContext.Provider value={wealth}>
      <Outlet />
    </AccountsWealthContext.Provider>
  );
}
