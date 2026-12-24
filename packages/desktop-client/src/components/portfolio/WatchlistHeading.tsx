import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { theme } from '@actual-app/components/theme';

import type { WatchlistSort, WatchlistSortKey } from './watchlistRows';
import { watchlistSortLabel } from './watchlistSortLabel';

/** A heading that sorts the list by its column, as the holdings table's do. */
export function WatchlistHeading({
  column,
  sort,
  onSort,
}: {
  column: WatchlistSortKey;
  sort: WatchlistSort;
  onSort: (key: WatchlistSortKey) => void;
}) {
  const { t } = useTranslation();
  const isSorted = sort.key === column;
  return (
    <Button
      variant="bare"
      onPress={() => onSort(column)}
      style={{
        display: 'inline-flex',
        margin: '-4px -5px',
        padding: '4px 5px',
        fontSize: 12,
        whiteSpace: 'nowrap',
        color: isSorted ? theme.pageText : theme.pageTextSubdued,
        fontWeight: isSorted ? 600 : 400,
      }}
    >
      {watchlistSortLabel(t, column)}
      {isSorted && (
        <span aria-hidden="true">{sort.isDescending ? ' ↓' : ' ↑'}</span>
      )}
    </Button>
  );
}
