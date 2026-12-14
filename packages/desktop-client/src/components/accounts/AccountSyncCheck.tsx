import { useRef, useState } from 'react';
import { Trans } from 'react-i18next';
import { useParams } from 'react-router';

import { Button } from '@actual-app/components/button';
import { SvgExclamationOutline } from '@actual-app/components/icons/v1';
import { Popover } from '@actual-app/components/popover';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { useUnlinkAccountMutation } from '#accounts';
import { isAccountFailedSync } from '#accounts/syncStatus';
import { isOnActualBankSync } from '#components/accounts/actualBankSync';
import { useAccounts } from '#hooks/useAccounts';

/**
 * Titlebar warning for an account whose last update through one of Actual's
 * bank-sync services failed. Big Money no longer offers those services, so
 * the only way out is to unlink the account (which clears the saved failure)
 * and connect it again through Plaid if wanted.
 */
export function AccountSyncCheck() {
  const { data: accounts = [] } = useAccounts();
  const { id } = useParams();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const unlinkAccount = useUnlinkAccountMutation();

  const account = id ? accounts.find(account => account.id === id) : undefined;
  if (
    !account ||
    !isAccountFailedSync(account) ||
    !isOnActualBankSync(account)
  ) {
    return null;
  }

  return (
    <View>
      <Button
        ref={triggerRef}
        variant="bare"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          color: theme.errorText,
          backgroundColor: theme.errorBackground,
          padding: '4px 8px',
          borderRadius: 4,
        }}
        onPress={() => setOpen(true)}
      >
        <SvgExclamationOutline
          style={{ width: 14, height: 14, marginRight: 5 }}
        />{' '}
        <Trans>This account stopped updating.</Trans>
      </Button>

      <Popover
        triggerRef={triggerRef}
        placement="bottom start"
        isOpen={open}
        onOpenChange={() => setOpen(false)}
        style={{ fontSize: 14, padding: 15, maxWidth: 400 }}
      >
        <div style={{ marginBottom: '1.25em' }}>
          <Trans>
            This account was linked through a bank sync service that Big Money
            no longer uses. Unlink it to keep it as an account you update by
            hand. Its transactions stay. To have it update again, connect the
            bank in Connections.
          </Trans>
        </div>

        <View style={{ justifyContent: 'flex-end', flexDirection: 'row' }}>
          <Button
            variant="primary"
            autoFocus
            onPress={() => {
              unlinkAccount.mutate({ id: account.id });
              setOpen(false);
            }}
          >
            <Trans>Unlink account</Trans>
          </Button>
        </View>
      </Popover>
    </View>
  );
}
