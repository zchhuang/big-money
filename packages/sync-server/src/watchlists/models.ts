// Watchlists (W5, FINANCIAL_DATA.md#watchlists): what a person may keep in
// one, checked before anything is stored. Pure: no storage, no transport.
import type {
  MarketAssetType,
  WatchlistItemChange,
  WatchlistTarget,
} from '@actual-app/core/types/models';

import { decimalToMoney } from '#financial/money';
import { parseSymbol } from '#market-data/models';

export const MAX_WATCHLISTS = 20;
export const MAX_ITEMS = 200;
export const MAX_NAME_LENGTH = 60;
export const MAX_NOTE_LENGTH = 2000;
/** Prices are kept to a ten-thousandth at most, as quotes are. */
const MAX_PRICE_SCALE = 4;

const ASSET_TYPES = [
  'stock',
  'etf',
  'mutual-fund',
] as const satisfies readonly MarketAssetType[];

/** A list's name as stored: trimmed, 1 to 60 characters. */
export function parseName(value: unknown): string {
  if (typeof value !== 'string') throw new Error('invalid-watchlist-name');
  const name = value.trim();
  if (!name || name.length > MAX_NAME_LENGTH) {
    throw new Error('invalid-watchlist-name');
  }
  return name;
}

export function parseTicker(value: unknown): string {
  const symbol = parseSymbol(value);
  if (!symbol) throw new Error('invalid-watchlist-symbol');
  return symbol;
}

export function parseAssetType(value: unknown): MarketAssetType | null {
  if (value === null || value === undefined) return null;
  const found = ASSET_TYPES.find(known => known === value);
  if (!found) throw new Error('invalid-watchlist-asset-type');
  return found;
}

function parseNote(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new Error('invalid-watchlist-note');
  const note = value.trim();
  if (note.length > MAX_NOTE_LENGTH) throw new Error('invalid-watchlist-note');
  return note || null;
}

/**
 * A target price from decimal text, as exact minor units in US dollars: at
 * least cents, at most four places. Zero and negative prices are refused.
 */
function parseTarget(value: unknown): WatchlistTarget | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') throw new Error('invalid-watchlist-target');
  const { direction, price }: Record<string, unknown> = { ...value };
  if (direction !== 'below' && direction !== 'above') {
    throw new Error('invalid-watchlist-target');
  }
  if (typeof price !== 'string' || price.length > 40) {
    throw new Error('invalid-watchlist-target');
  }
  const decimal = price.trim().replace(/^\$/, '').replace(/,/g, '');
  const match = /^\d{1,12}(?:\.(\d{1,12}))?$/.exec(decimal);
  if (!match) throw new Error('invalid-watchlist-target');
  // Places that count: trailing zeros do not.
  const fraction = match[1] ?? '';
  let places = fraction.length;
  while (places > 0 && fraction[places - 1] === '0') places--;
  if (places > MAX_PRICE_SCALE) throw new Error('invalid-watchlist-target');
  const money = decimalToMoney(decimal, {
    code: 'USD',
    scale: Math.max(2, places),
  });
  if (BigInt(money.minor) <= 0n) throw new Error('invalid-watchlist-target');
  return { direction, price: money };
}

/** What a person changes on an item: its note and its target. */
export function parseItemChange(value: unknown): {
  note: string | null;
  target: WatchlistTarget | null;
} {
  if (typeof value !== 'object' || value === null) {
    throw new Error('invalid-watchlist-item');
  }
  const change: Partial<Record<keyof WatchlistItemChange, unknown>> = value;
  return { note: parseNote(change.note), target: parseTarget(change.target) };
}
