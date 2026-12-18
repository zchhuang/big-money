import { Trans } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import { useQuery } from '@tanstack/react-query';

import { financialQueries } from '#financial/queries';

import { useEquityChange } from './useEquityChange';

type NotInBudgetProps = { accountId: string | null; name: string };

/**
 * Says when a company's investment account is not in the open budget (a
 * second budget, or adding it failed), with a way to add it: until then its
 * value is in no net worth here.
 */
export function NotInBudget({ accountId, name }: NotInBudgetProps) {
  const { data: accounts = [], isFetched } = useQuery(
    financialQueries.accounts(),
  );
  const { run, isWorking, error } = useEquityChange();
  const account = accounts.find(({ id }) => id === accountId);
  if (!isFetched || !account || account.actualAccountId !== null) return null;

  return (
    <View
      role="status"
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '8px 16px',
        padding: '10px 14px',
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
      }}
    >
      <span>
        <Trans>
          {{ name }} is not in this budget, so it is not in this net worth.
        </Trans>
      </span>
      <Button
        isDisabled={isWorking}
        onPress={() =>
          void run(() =>
            send('financial-account-map-new', {
              id: account.id,
              name,
              // The budget's day, so the opening counts today.
              importStartDate: monthUtils.currentDay(),
            }),
          )
        }
      >
        <Trans>Add to this budget</Trans>
      </Button>
      {error && <span style={{ color: theme.errorText }}>{error}</span>}
    </View>
  );
}
