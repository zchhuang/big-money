import { Trans, useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';
import { useQuery } from '@tanstack/react-query';

import { ChangeList } from './ChangeList';
import { pickRecent } from './pickRecent';
import { wealthQueries } from './queries';
import { WealthAlert } from './WealthAlert';
import { WealthPanel } from './WealthPanel';

type LargestChangesProps = {
  accounts: WealthAccount[];
  from: string;
  to: string;
  /** Said when there are none. */
  emptyText: string;
};

/** The period's biggest rows, leaving out moves between accounts. */
export function LargestChanges({
  accounts,
  from,
  to,
  emptyText,
}: LargestChangesProps) {
  const { t } = useTranslation();
  const { data, isError, refetch } = useQuery(wealthQueries.changes(from, to));
  const changes = pickRecent(data ?? [], accounts);
  return (
    <WealthPanel title={t('Largest changes')}>
      {isError && (
        <WealthAlert onRetry={() => void refetch()}>
          <Trans>These could not be loaded.</Trans>
        </WealthAlert>
      )}
      {data && changes.length === 0 && (
        <span style={{ color: theme.pageTextSubdued }}>{emptyText}</span>
      )}
      <ChangeList changes={changes} accounts={accounts} />
    </WealthPanel>
  );
}
