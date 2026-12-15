// Whether a holdings read brought something the last one did not. Pure.
import { stable } from '#financial/validation';

type StoredRecord = { id: string; value: unknown };

// The time of day a price was set is not kept (normalize.ts), so a new one
// alone changes nothing.
function contentOf(value: unknown) {
  if (typeof value !== 'object' || value === null) return value;
  return { ...value, institution_price_datetime: undefined };
}
function closeDate(value: unknown) {
  return typeof value === 'object' &&
    value !== null &&
    'close_price_as_of' in value
    ? (value.close_price_as_of ?? null)
    : null;
}

/**
 * Whether the holdings differ: a quantity (cash is one), a price, its date, a
 * cost or a position gained or gone, or a security with another closing date.
 * Any of these makes a new holding snapshot or close, which says nothing about
 * deposits or splits until activity is read after it.
 */
export function holdingsChanged(
  before: {
    holdings: readonly StoredRecord[];
    securities: readonly StoredRecord[];
  },
  after: {
    holdings: readonly StoredRecord[];
    securities: readonly StoredRecord[];
  },
): boolean {
  // Through JSON, as the stored ones have been.
  const key = (value: unknown) =>
    stable(JSON.parse(JSON.stringify(contentOf(value) ?? null)));
  const held = new Map(
    before.holdings.map(({ id, value }) => [id, key(value)]),
  );
  if (
    held.size !== after.holdings.length ||
    after.holdings.some(({ id, value }) => held.get(id) !== key(value))
  ) {
    return true;
  }
  const closed = new Map(
    before.securities.map(({ id, value }) => [id, closeDate(value)]),
  );
  return after.securities.some(
    ({ id, value }) => closeDate(value) !== (closed.get(id) ?? null),
  );
}
