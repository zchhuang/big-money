import type { RuleConditionEntity } from '@actual-app/core/types/models';
import { v4 as uuidv4 } from 'uuid';

type TransactionsSearch =
  | { payee: string }
  | { category: string }
  | { text: string };

/**
 * Where app search shows transactions from every account. `searchKey` tells
 * the route to start the page again, since it may be open already.
 */
export function getTransactionsTarget(
  search: TransactionsSearch,
  isNarrowWidth: boolean,
) {
  const condition = (
    field: 'payee' | 'category',
    value: string,
  ): RuleConditionEntity[] => [{ field, op: 'is', value, type: 'id' }];

  return {
    // On a phone `/accounts` is the list of accounts, not transactions.
    path: isNarrowWidth ? '/accounts/all' : '/accounts',
    state: {
      goBack: true,
      searchKey: uuidv4(),
      ...('text' in search
        ? { search: search.text }
        : {
            filterConditions:
              'payee' in search
                ? condition('payee', search.payee)
                : condition('category', search.category),
          }),
    },
  };
}
