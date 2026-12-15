import type { Price } from './models';

// Tells a price that moved by a split from any other (W5.1). A broker can show
// a split's new price a day before its new share count, or the other way
// round, and for that day the value is wrong by the split. Pure.

/** Subtypes of records by which an issuer changed the share count. */
const SPLITS = new Set(['split', 'stock distribution', 'spin off', 'merger']);
export function isSplitRecord({ subtype }: { subtype: string | null }) {
  return subtype !== null && SPLITS.has(subtype);
}

/** The common splits, as new shares for old ones. */
const RATIOS: ReadonlyArray<readonly [bigint, bigint]> = [
  [3n, 2n],
  [2n, 1n],
  [3n, 1n],
  [4n, 1n],
  [5n, 1n],
  [10n, 1n],
  [20n, 1n],
];
/** The market moves the price on the day of a split too: up to this percent. */
const MARKET_MOVE = 10n;

/** Whether one price is the other times a common split, either way. */
function isSplitSized(from: bigint, to: bigint): boolean {
  if (from <= 0n || to <= 0n) return false;
  // to ÷ from is within MARKET_MOVE percent of times ÷ over.
  const isNear = (times: bigint, over: bigint) => {
    const expected = from * times * 100n;
    const off = to * over * 100n - expected;
    return (off < 0n ? -off : off) <= from * times * MARKET_MOVE;
  };
  return RATIOS.some(
    ([most, least]) => isNear(most, least) || isNear(least, most),
  );
}

export function isSplitSizedPrice(from: Price, to: Price): boolean {
  if (from.code !== to.code) return false;
  const scale = Math.max(from.scale, to.scale);
  const units = (price: Price) =>
    BigInt(price.units) * 10n ** BigInt(scale - price.scale);
  return isSplitSized(units(from), units(to));
}
