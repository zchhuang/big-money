import { useEffect, useState } from 'react';
import { Outlet, useLocation, useParams } from 'react-router';

import { isWealthClass } from '@actual-app/core/shared/wealth/wealthModel';

import { AccountsWealthContext } from '#components/accounts/list/accountsWealth';
import { AFTER_ROWS, useWealth } from '#components/wealth/useWealth';

/** Gives both tabs of Accounts the figures of Wealth. */
export function PhoneAccountsLayout() {
  const isList = useLocation().pathname === '/accounts';
  const { id } = useParams();
  // The other views show transactions without them, so those come first.
  const isNeeded = isList || isWealthClass(id);
  const [isLater, setIsLater] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsLater(true), AFTER_ROWS);
    return () => clearTimeout(timer);
  }, []);

  const wealth = useWealth({
    isSecondary: !isList,
    isAsked: isNeeded || isLater,
  });
  return (
    <AccountsWealthContext.Provider value={wealth}>
      <Outlet />
    </AccountsWealthContext.Provider>
  );
}
