import { Trans } from 'react-i18next';

import { ButtonWithLoading } from '@actual-app/components/button';
import { TO_REVIEW_FILTER } from '@actual-app/core/shared/categorization/to-review';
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
    () => query && query.filter(TO_REVIEW_FILTER).select('id').limit(1),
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
