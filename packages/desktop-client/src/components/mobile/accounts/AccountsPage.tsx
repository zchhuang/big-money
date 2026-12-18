import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router';

import { Button } from '@actual-app/components/button';
import { SvgAdd } from '@actual-app/components/icons/v1';

import { useSyncAndDownloadMutation } from '#accounts';
import { PullToRefresh } from '#components/mobile/PullToRefresh';
import { MobilePageHeader, Page } from '#components/Page';
import { useAccounts } from '#hooks/useAccounts';
import { replaceModal } from '#modals/modalsSlice';
import { useDispatch } from '#redux';

import { AccountsByType } from './AccountsByType';
import { AccountsTabs } from './AccountsTabs';
import { ALL_ACCOUNTS_ID } from './allAccountsId';
import { NoAccounts } from './NoAccounts';

/** The Accounts tab: every account by type, with what it holds. */
export function AccountsPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const dispatch = useDispatch();
  const { data: accounts = [], isPending } = useAccounts();
  const { mutate: syncAndDownload } = useSyncAndDownloadMutation();

  // Links to the transactions of a report land here with their filters.
  if (location.state?.filterConditions?.length > 0) {
    return (
      <Navigate
        to={`/accounts/${ALL_ACCOUNTS_ID}`}
        state={location.state}
        replace
      />
    );
  }

  const onAddAccount = () =>
    dispatch(replaceModal({ modal: { name: 'add-account' } }));

  return (
    <Page
      header={
        <MobilePageHeader
          title={t('Accounts')}
          privacyToggle
          rightContent={
            <Button
              variant="bare"
              aria-label={t('Add account')}
              style={{ margin: 10 }}
              onPress={onAddAccount}
            >
              <SvgAdd width={20} height={20} />
            </Button>
          }
        />
      }
      padding={0}
    >
      <AccountsTabs />
      {accounts.length === 0 ? (
        !isPending && <NoAccounts onAddAccount={onAddAccount} />
      ) : (
        <PullToRefresh onRefresh={async () => syncAndDownload({})}>
          <AccountsByType accounts={accounts} />
        </PullToRefresh>
      )}
    </Page>
  );
}
