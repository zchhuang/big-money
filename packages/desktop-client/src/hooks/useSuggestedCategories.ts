import { useMemo } from 'react';

import { useCategoriesById } from './useCategories';
import { useReviewSummary } from './useReviewSummary';

/**
 * The transactions Review suggests a category for, undefined until known, and
 * the suggested category's name by transaction ID.
 */
export function useSuggestedCategories(): {
  ids: string[] | undefined;
  names: Record<string, string>;
} {
  const { data: categories } = useCategoriesById();
  const suggestions = useReviewSummary()?.suggestions;
  const ids = useMemo(
    () => suggestions && Object.keys(suggestions),
    [suggestions],
  );
  const names = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(suggestions ?? {}).flatMap(([id, category]) => {
          const name = categories?.list[category]?.name;
          return name ? [[id, name]] : [];
        }),
      ),
    [suggestions, categories],
  );
  return { ids, names };
}
