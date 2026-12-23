import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';
import { useQuery } from '@tanstack/react-query';

import { ChangeList } from './ChangeList';
import { pickRecent } from './pickRecent';
import { RECENT_DAYS, wealthQueries } from './queries';
import { WealthPanel } from './WealthPanel';

/** The biggest recent transactions that changed net worth, newest first. */
export function RecentChanges({ accounts }: { accounts: WealthAccount[] }) {
  const { t } = useTranslation();
  const { data } = useQuery(wealthQueries.recent());
  if (!data) return null;
  const changes = pickRecent(data, accounts);
  return (
    <WealthPanel
      title={t('Recent changes')}
      action={
        <span style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {t('largest in {{count}} days', { count: RECENT_DAYS })}
        </span>
      }
    >
      {changes.length === 0 && (
        <span style={{ color: theme.pageTextSubdued }}>
          <Trans>No transactions lately.</Trans>
        </span>
      )}
      <ChangeList changes={changes} accounts={accounts} />
    </WealthPanel>
  );
}
