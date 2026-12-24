import type {
  MarketQuote,
  PortfolioHolding,
  PortfolioPrice,
  WatchlistItem,
  WatchlistTarget,
} from '@actual-app/core/types/models';

import { changeFrom, holdingOf } from './marketPrices';

/** A heading a watchlist sorts by. `added`: the order they were added in. */
export type WatchlistSortKey =
  | 'added'
  | 'symbol'
  | 'price'
  | 'day'
  | 'target'
  | 'held'
  | 'note';

export type WatchlistSort = { key: WatchlistSortKey; isDescending: boolean };

export type TargetDistance = {
  /** How far the price has to move to the target, in percent of the price. */
  percent: number;
  /** The price is at or past the target, on the side it is watched from. */
  isReached: boolean;
};

export type WatchlistRow = {
  item: WatchlistItem;
  quote: MarketQuote | null;
  day: { amount: PortfolioPrice; percent: number } | null;
  toTarget: TargetDistance | null;
  /** The user's holding of it, by ticker and kind (L034), or null. */
  holdingId: string | null;
};

export function targetPrice(target: WatchlistTarget): PortfolioPrice {
  return {
    code: target.price.code,
    scale: target.price.scale,
    units: target.price.minor,
  };
}

/** Exact: the price and the target are compared in whole units. */
export function targetDistance(
  target: WatchlistTarget,
  price: PortfolioPrice,
): TargetDistance | null {
  const move = changeFrom(price, targetPrice(target));
  if (!move) return null;
  const units = BigInt(move.amount.units);
  return {
    percent: move.percent,
    isReached: target.direction === 'below' ? units >= 0n : units <= 0n,
  };
}

/** Each item with its price, day change, distance to target and holding. */
export function watchlistRows(
  items: readonly WatchlistItem[],
  quotes: ReadonlyMap<string, MarketQuote>,
  positions: ReadonlyArray<
    Pick<PortfolioHolding, 'holdingId' | 'ticker' | 'type'>
  >,
): WatchlistRow[] {
  return items.map(item => {
    const quote = quotes.get(item.symbol) ?? null;
    return {
      item,
      quote,
      day: quote ? changeFrom(quote.previousClose, quote.price) : null,
      toTarget:
        quote && item.target ? targetDistance(item.target, quote.price) : null,
      holdingId: holdingOf(positions, item.symbol, item.assetType),
    };
  });
}

function priceValue(price: PortfolioPrice): number {
  return Number(price.units) / 10 ** price.scale;
}

/** A number or text to sort by; null sorts last, whichever way. */
function sortValue(
  row: WatchlistRow,
  key: WatchlistSortKey,
  index: number,
): number | string | null {
  switch (key) {
    case 'symbol':
      return row.item.symbol;
    case 'price':
      return row.quote ? priceValue(row.quote.price) : null;
    case 'day':
      return row.day?.percent ?? null;
    case 'target':
      // Closest first: a reached target is no distance away.
      return row.toTarget
        ? row.toTarget.isReached
          ? 0
          : Math.abs(row.toTarget.percent)
        : null;
    case 'held':
      return row.holdingId ? 0 : 1;
    case 'note':
      return row.item.note?.toLocaleLowerCase() ?? null;
    default:
      return index;
  }
}

export function sortWatchlistRows(
  rows: readonly WatchlistRow[],
  { key, isDescending }: WatchlistSort,
): WatchlistRow[] {
  return rows
    .map((row, index) => ({ row, index, value: sortValue(row, key, index) }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) {
        return a.value === b.value ? a.index - b.index : a.value ? -1 : 1;
      }
      const order =
        typeof a.value === 'string' && typeof b.value === 'string'
          ? a.value.localeCompare(b.value)
          : Number(a.value) - Number(b.value);
      return (isDescending ? -order : order) || a.index - b.index;
    })
    .map(({ row }) => row);
}

/** The first click on a heading sorts the way most people want first. */
export function nextSort(
  current: WatchlistSort,
  key: WatchlistSortKey,
): WatchlistSort {
  if (current.key === key) {
    return { key, isDescending: !current.isDescending };
  }
  return { key, isDescending: key === 'price' || key === 'day' };
}
