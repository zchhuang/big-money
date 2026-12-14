import type { CSSProperties } from 'react';

import { View } from '@actual-app/components/view';
import { useQuery } from '@tanstack/react-query';

import { financialQueries, mappedAccountIds } from '#financial/queries';

import { AutomaticSyncSettings } from './AutomaticSyncSettings';

type AutomaticUpdatesProps = {
  style?: CSSProperties;
};

/**
 * How often Plaid data is brought into the budget on its own
 * (`useAutomaticBankSync`). Shown once a budget account is mapped from Plaid:
 * before that there is nothing to bring in.
 */
export function AutomaticUpdates({ style }: AutomaticUpdatesProps) {
  const { data: financialAccounts = [] } = useQuery(
    financialQueries.accounts(),
  );
  if (mappedAccountIds(financialAccounts).length === 0) return null;
  return (
    <View style={style}>
      <AutomaticSyncSettings />
    </View>
  );
}
