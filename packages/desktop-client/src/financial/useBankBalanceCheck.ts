import { useEffect, useState } from 'react';

import { listen, send } from '@actual-app/core/platform/client/connection';
import type { BankBalanceCheck } from '@actual-app/core/server/financial-sync/models';
import type { AccountEntity } from '@actual-app/core/types/models';

import { useSheetValue } from '#hooks/useSheetValue';
import * as bindings from '#spreadsheet/bindings';

/**
 * The account set against the bank balance from its last sync. Read again
 * whenever the account's balance changes here and after changes arrive from
 * another device or a sync.
 */
export function useBankBalanceCheck(
  accountId: AccountEntity['id'],
): BankBalanceCheck | null {
  const [check, setCheck] = useState<BankBalanceCheck | null>(null);
  const [version, setVersion] = useState(0);
  const balance = useSheetValue<'account', 'balance'>(
    bindings.accountBalance(accountId),
  );

  useEffect(
    () =>
      listen('sync-event', event => {
        if (event.type === 'applied' || event.type === 'success') {
          setVersion(v => v + 1);
        }
      }),
    [],
  );

  useEffect(() => {
    let current = true;
    send('financial-balance-check', { accountId }).then(
      next => {
        if (current) setCheck(next);
      },
      () => {
        if (current) setCheck(null);
      },
    );
    return () => {
      current = false;
    };
  }, [accountId, balance, version]);

  return check;
}
