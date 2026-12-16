import { Trans } from 'react-i18next';

import { ButtonWithLoading } from '@actual-app/components/button';
import type { Query } from '@actual-app/core/shared/query';

import { useQuery } from '#hooks/useQuery';

type CategorizeAllButtonProps = {
  /** Everything the page shows, loaded or not. */
  query: Query | null;
  isCategorizing: boolean;
  onPress: () => void;
};

/** Categorizes what the page shows. Not there when all of it has a category. */
export function CategorizeAllButton({
  query,
  isCategorizing,
  onPress,
}: CategorizeAllButtonProps) {
  // What Review would list of it.
  const { data } = useQuery<{ id: string }>(
    () =>
      query &&
      query
        .filter({
          category: null,
          is_parent: false,
          transfer_id: null,
          starting_balance_flag: false,
          amount: { $ne: 0 },
          'account.offbudget': false,
          'account.closed': false,
          'payee.transfer_acct': null,
        })
        .select('id')
        .limit(1),
    [query],
  );
  if (!isCategorizing && !data?.length) return null;
  return (
    <ButtonWithLoading
      variant="bare"
      isLoading={isCategorizing}
      onPress={onPress}
    >
      <Trans>Categorize all</Trans>
    </ButtonWithLoading>
  );
}
