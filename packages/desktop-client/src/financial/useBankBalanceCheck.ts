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
  // Kept with the account it was read for, so another account's figures
  // never show while the next one loads.
  const [loaded, setLoaded] = useState<{
    accountId: string;
    check: BankBalanceCheck | null;
  } | null>(null);
  const [version, setVersion] = useState(0);
  const balance = useSheetValue<'account', 'balance'>(
    bindings.accountBalance(accountId),
  );

  useEffect(
    () =>
      listen('sync-event', event => {
        // Only changes that can move the check: rows, the kept bank
        // balance, the account itself.
        if (
          (event.type === 'applied' || event.type === 'success') &&
          event.tables.some(table =>
            ['transactions', 'preferences', 'accounts'].includes(table),
          )
        ) {
          setVersion(v => v + 1);
        }
      }),
    [],
  );

  useEffect(() => {
    let current = true;
    send('financial-balance-check', { accountId }).then(
      next => {
        if (current) setLoaded({ accountId, check: next });
      },
      () => {
        if (current) setLoaded({ accountId, check: null });
      },
    );
    return () => {
      current = false;
    };
  }, [accountId, balance, version]);

  return loaded?.accountId === accountId ? loaded.check : null;
}
