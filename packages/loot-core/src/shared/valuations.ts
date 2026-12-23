import type { ObjectExpression } from '#shared/query';
import type { TransactionEntity } from '#types/models';

const VALUATION_ID = 'big-money:valuation:';

/**
 * An investment account's monthly changes in market value: rows that keep its
 * balance right (docs/big-money/FINANCIAL_DATA.md, Tracking accounts). They are
 * no payment, so lists of transactions leave them out.
 */
export const VALUATION_ROWS = {
  imported_id: { $like: `${VALUATION_ID}%` },
} satisfies ObjectExpression;

/** Every other row, one with no import ID included. */
export const NOT_VALUATION_ROWS = {
  imported_id: { $notlike: `${VALUATION_ID}%` },
} satisfies ObjectExpression;

export function isValuationRow({
  imported_id,
}: Pick<TransactionEntity, 'imported_id'>) {
  return !!imported_id?.startsWith(VALUATION_ID);
}
