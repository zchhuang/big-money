import { send } from '@actual-app/core/platform/client/connection';
import type { ObjectExpression } from '@actual-app/core/shared/query';
import type {
  RuleConditionEntity,
  TransactionFilterEntity,
} from '@actual-app/core/types/models';

export type ConditionEntity =
  | Partial<RuleConditionEntity>
  | TransactionFilterEntity;

export function isTransactionFilterEntity(
  filter: ConditionEntity,
): filter is TransactionFilterEntity {
  return 'id' in filter;
}

/** A page's filters as one filter for a query; null when there are none. */
export async function conditionsFilter(
  conditions: readonly ConditionEntity[],
  conditionsOp: 'and' | 'or',
): Promise<ObjectExpression | null> {
  if (conditions.length === 0) return null;
  const customQueryFilters = conditions.flatMap(condition =>
    !isTransactionFilterEntity(condition) && condition.queryFilter
      ? [condition.queryFilter]
      : [],
  );
  const { filters } = await send('make-filters-from-conditions', {
    conditions: conditions.filter(
      condition =>
        isTransactionFilterEntity(condition) || !condition.customName,
    ),
  });
  return {
    [conditionsOp === 'or' ? '$or' : '$and']: [
      ...filters,
      ...customQueryFilters,
    ],
  };
}
