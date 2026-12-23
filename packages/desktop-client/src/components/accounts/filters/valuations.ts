import type { Query } from '@actual-app/core/shared/query';
import {
  isValuationRow,
  NOT_VALUATION_ROWS,
  VALUATION_ROWS,
} from '@actual-app/core/shared/valuations';
import type {
  RuleConditionEntity,
  TransactionEntity,
} from '@actual-app/core/types/models';
import { isEqual } from 'es-toolkit/compat';
import type { TFunction } from 'i18next';

import { isTransactionFilterEntity } from './conditionsFilter';
import type { ConditionEntity } from './conditionsFilter';

/** Lists the market value changes a page otherwise leaves out. */
export function valuationsCondition(t: TFunction) {
  return {
    field: 'imported_payee',
    op: 'is',
    value: 'Market value change',
    type: 'string',
    customName: t('Market value changes'),
    queryFilter: VALUATION_ROWS,
  } satisfies RuleConditionEntity;
}

/** Whether a page's filters ask for market value changes. */
export function asksForValuations(conditions: readonly ConditionEntity[]) {
  return conditions.some(
    condition =>
      !isTransactionFilterEntity(condition) &&
      isEqual(condition.queryFilter, VALUATION_ROWS),
  );
}

/** A page's query without market value changes, unless its filters ask. */
export function withoutValuations(
  query: Query,
  conditions: readonly ConditionEntity[],
): Query {
  return asksForValuations(conditions)
    ? query
    : query.filter(NOT_VALUATION_ROWS);
}

/**
 * The same for rows already loaded: running balances need every row, so there
 * they are left out only from what is shown.
 */
export function listedRows<T extends TransactionEntity>(
  transactions: T[],
  conditions: readonly ConditionEntity[],
): T[] {
  // One the user split stays, with its parts, as the query leaves it.
  const isHidden = (row: T) => isValuationRow(row) && !row.is_parent;
  return asksForValuations(conditions) || !transactions.some(isHidden)
    ? transactions
    : transactions.filter(row => !isHidden(row));
}
