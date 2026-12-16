import type { ReactNode } from 'react';
import { Trans } from 'react-i18next';

import { theme } from '@actual-app/components/theme';

import { useSelector } from '#redux';

type SyncingLabelProps = {
  accountId: string;
  /** What to say the rest of the time. */
  children: ReactNode;
};

/** Says that an account is being refreshed, while it is. */
export function SyncingLabel({ accountId, children }: SyncingLabelProps) {
  const isSyncing = useSelector(state =>
    state.account.accountsSyncing.includes(accountId),
  );
  return isSyncing ? (
    <span style={{ color: theme.pageTextSubdued }}>
      <Trans>Refreshing…</Trans>
    </span>
  ) : (
    children
  );
}
