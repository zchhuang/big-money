import { Outlet } from 'react-router';

import { View } from '@actual-app/components/view';

import { PageFrame } from '#components/PageFrame';
import { useWealth } from '#components/wealth/useWealth';
import { useHasAccountList } from '#hooks/useHasAccountList';

import { AccountList } from './AccountList';
import { AccountsWealthContext } from './accountsWealth';

/** The account list beside the account page, on a window with room for both. */
export function DesktopAccountsLayout() {
  const wealth = useWealth({ isSecondary: true });
  const hasList = useHasAccountList();
  return (
    <AccountsWealthContext.Provider value={wealth}>
      <PageFrame width="columns">
        <View style={{ flex: 1, flexDirection: 'row', minHeight: 0 }}>
          {hasList && <AccountList wealth={wealth} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Outlet />
          </View>
        </View>
      </PageFrame>
    </AccountsWealthContext.Provider>
  );
}
