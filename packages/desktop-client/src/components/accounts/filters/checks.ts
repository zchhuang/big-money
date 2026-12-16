import { TO_REVIEW_FILTER } from '@actual-app/core/shared/categorization/to-review';
import { q } from '@actual-app/core/shared/query';
import type { ObjectExpression, Query } from '@actual-app/core/shared/query';
import { chunk } from 'es-toolkit/compat';

import { accountFilter } from '#queries';

/**
 * What still needs a person. `category`: no category, and none suggested.
 * `review`: what Review lists, suggestions included.
 */
export type Check = 'category' | 'review';

// SQLite allows 1,000 conditions nested one in another.
const CHUNK = 400;

export function checkFilter(
  check: Check,
  suggestedIds: readonly string[],
): ObjectExpression {
  if (check === 'review') return { $and: [TO_REVIEW_FILTER] };
  return {
    $and: [
      accountFilter('uncategorized'),
      ...chunk(suggestedIds, CHUNK).map(ids => ({
        $and: ids.map(id => ({ id: { $ne: id } })),
      })),
    ],
  };
}

/** The rows a query matches, for counting: no order, and a split's parts. */
export function rowsOf(query: Query): Query {
  return query
    .serialize()
    .filterExpressions.reduce(
      (rows, expression) => rows.filter(expression),
      q('transactions').options({ splits: 'inline' }),
    );
}
