import { useEffect, useState } from 'react';

import { send } from '@actual-app/core/platform/client/connection';
import type { AccountEntity } from '@actual-app/core/types/models';

/**
 * How many of an account's bank transactions bank sync would hold back now
 * (the held list, W2.3 slice 2), read again whenever `version` changes,
 * and not at all while it is null (no balance check: no mapped account).
 * Null until read, and when the list cannot be read: the balance check then
 * says nothing about it, and Review says why.
 */
export function useHeldCount(
  accountId: AccountEntity['id'],
  version: string | null,
): number | null {
  const [loaded, setLoaded] = useState<{
    accountId: string;
    count: number | null;
  } | null>(null);

  useEffect(() => {
    if (version === null) return;
    let current = true;
    send('financial-held-review', { accountId }).then(
      result => {
        if (!current) return;
        setLoaded({
          accountId,
          count: result && 'data' in result ? result.data.rows.length : null,
        });
      },
      () => {
        if (current) setLoaded({ accountId, count: null });
      },
    );
    return () => {
      current = false;
    };
  }, [accountId, version]);

  return version !== null && loaded?.accountId === accountId
    ? loaded.count
    : null;
}
