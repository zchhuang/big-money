import { Fragment } from 'react';
import { Trans } from 'react-i18next';
import { useParams } from 'react-router';

import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { isWealthClass } from '@actual-app/core/shared/wealth/wealthModel';

import { useAccountsWealth } from '#components/accounts/list/accountsWealth';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { SchedulesProvider } from '#hooks/useCachedSchedules';
import { getSchedulesQuery } from '#hooks/useSchedules';
import { useSyncedPref } from '#hooks/useSyncedPref';

import { AccountTransactions } from './AccountTransactions';
import { ALL_ACCOUNTS_ID } from './allAccountsId';

/** The Transactions tab: of every account, of one type or side, or of one. */
export function AccountPage() {
  const { id } = useParams();
  const view = id === ALL_ACCOUNTS_ID ? undefined : id;
  const wealth = useAccountsWealth();
  const [numberFormat] = useSyncedPref('numberFormat');
  const [hideFraction] = useSyncedPref('hideFraction');

  let typeAccountIds: string[] | undefined;
  if (isWealthClass(view)) {
    if (wealth?.kind === 'failed') {
      return (
        <View style={{ padding: spacing.lg }}>
          <WealthAlert onRetry={wealth.retry}>
            <Trans>Your accounts could not be loaded.</Trans>
          </WealthAlert>
        </View>
      );
    }
    // Which accounts a type holds is Wealth's to say.
    if (wealth?.kind !== 'ready') return null;
    typeAccountIds = wealth.accounts
      .filter(account => account.class === view)
      .map(account => account.id);
  }

  return (
    <SchedulesProvider query={getSchedulesQuery(typeAccountIds ?? view)}>
      {/* Another view starts over; another number format writes all again. */}
      <Fragment
        key={[view, typeAccountIds?.join(), numberFormat, hideFraction].join()}
      >
        <AccountTransactions view={view} typeAccountIds={typeAccountIds} />
      </Fragment>
    </SchedulesProvider>
  );
}
