import { TO_REVIEW_FILTER } from '@actual-app/core/shared/categorization/to-review';
import { q } from '@actual-app/core/shared/query';
import type { ObjectExpression, Query } from '@actual-app/core/shared/query';
import { chunk } from 'es-toolkit/compat';

import { accountFilter } from '#queries';

/**
 * What still needs a person. `category`: no category, and none suggested.
 * `review`: what Review lists, suggestions included. `owed`: someone still
 * owes the user back for it.
 */
export type Check = 'category' | 'review' | 'owed';

// SQLite allows 1,000 conditions nested one in another.
const CHUNK = 400;

export function checkFilter(
  check: Check,
  suggestedIds: readonly string[],
  owedIds: readonly string[] = [],
): ObjectExpression {
  if (check === 'review') return { $and: [TO_REVIEW_FILTER] };
  if (check === 'owed') {
    // Matches nothing when nothing is owed.
    if (owedIds.length === 0) return { id: { $eq: null } };
    return {
      $or: chunk(owedIds, CHUNK).map(ids => ({ id: { $oneof: ids } })),
    };
  }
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
