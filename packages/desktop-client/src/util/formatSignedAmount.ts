import { integerToCurrency } from '@actual-app/core/shared/util';

/** Format a stored amount for display; editable fields keep their existing format. */
export function formatSignedAmount(amount: number): string {
  const sign = amount < 0 ? '−' : amount > 0 ? '+' : '';
  return sign + integerToCurrency(Math.abs(amount));
}
