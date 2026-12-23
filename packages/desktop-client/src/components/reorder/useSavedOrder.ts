import { useSyncedPref } from '#hooks/useSyncedPref';

import { mergeOrder, parseOrder } from './savedOrder';

type OrderPref =
  | 'accounts-type-order'
  | 'portfolio-account-order'
  | 'portfolio-holding-order'
  | 'portfolio-kind-order';

/**
 * An order kept with the budget, so every device shows it. Saving one is
 * undone as any other change.
 */
export function useSavedOrder(
  pref: OrderPref,
): [readonly string[], (ids: readonly string[]) => void] {
  const [value, setValue] = useSyncedPref(pref);
  const order = parseOrder(value);
  return [order, ids => setValue(JSON.stringify(mergeOrder(order, ids)))];
}
