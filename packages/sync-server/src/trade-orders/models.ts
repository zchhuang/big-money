// The trade log (W5, FINANCIAL_DATA.md#trade-log): what a person may record
// of an order they placed at their broker, checked before anything is
// stored, and when a placed order has most likely expired. Pure: no storage,
// no transport.
import type {
  MarketAssetType,
  PortfolioQuantity,
  TradeOrderDraft,
  TradeOrderHandStatus,
  TradeOrderPricing,
  TradeOrderSide,
  TradeOrderSize,
  TradeOrderStatus,
  TradeOrderTimeInForce,
  TradeOrderTrail,
  TradeOrderType,
} from '@actual-app/core/types/models';

import type { Money } from '#financial/models';
import { decimalToMoney } from '#financial/money';
import { dayAfter, tradingDayOf } from '#financial/portfolio/trading-days';
import { newYorkDay, newYorkTime } from '#market-data/clock';
import { parseSymbol } from '#market-data/models';

export const MAX_ORDERS = 5000;
export const MAX_TEXT_LENGTH = 2000;
export const MAX_BROKER_ORDER_ID_LENGTH = 40;
/** Prices are kept to a ten-thousandth at most, as quotes are. */
const MAX_PRICE_SCALE = 4;
/** Fractional shares, to a millionth. */
const MAX_QUANTITY_SCALE = 6;

const SIDES = [
  'buy',
  'sell',
  'sell-short',
  'buy-to-cover',
] as const satisfies readonly TradeOrderSide[];
const TYPES = [
  'market',
  'limit',
  'stop',
  'stop-limit',
  'trailing-stop',
] as const satisfies readonly TradeOrderType[];
const HAND_STATUSES = [
  'planned',
  'placed',
  'cancelled',
  'rejected',
] as const satisfies readonly TradeOrderHandStatus[];
const TIMES_IN_FORCE = [
  'day',
  'gtc',
  'good-till',
] as const satisfies readonly TradeOrderTimeInForce['kind'][];

/** Statuses that only fills set; a hand edit cannot leave them. */
export const FILL_STATUSES: ReadonlySet<TradeOrderStatus> = new Set([
  'partially-filled',
  'filled',
]);

const ASSET_TYPES = [
  'stock',
  'etf',
  'mutual-fund',
] as const satisfies readonly MarketAssetType[];

function parseAssetType(value: unknown): MarketAssetType | null {
  if (value === null || value === undefined) return null;
  return oneOf(ASSET_TYPES, value, 'invalid-trade-order-asset-type');
}

function oneOf<T extends string>(
  known: readonly T[],
  value: unknown,
  reason: string,
): T {
  const found = known.find(entry => entry === value);
  if (!found) throw new Error(reason);
  return found;
}

/**
 * A positive decimal from text, with its places: `$1,250.5` is `1250.5` with
 * one place. Bounded before it is read, so long input costs nothing.
 */
function positiveDecimal(
  value: unknown,
  maxPlaces: number,
  reason: string,
): { decimal: string; places: number } {
  if (typeof value !== 'string' || value.length > 40) throw new Error(reason);
  const decimal = value.trim().replace(/^\$/, '').replace(/,/g, '');
  const match = /^\d{1,12}(?:\.(\d{1,12}))?$/.exec(decimal);
  if (!match) throw new Error(reason);
  // Places that count: trailing zeros do not.
  const fraction = match[1] ?? '';
  let places = fraction.length;
  while (places > 0 && fraction[places - 1] === '0') places--;
  if (places > maxPlaces) throw new Error(reason);
  if (!/[1-9]/.test(decimal)) throw new Error(reason);
  return { decimal, places };
}

/** A price in exact US dollar minor units: at least cents, at most four places. */
function parsePrice(value: unknown, reason: string): Money {
  const { decimal, places } = positiveDecimal(value, MAX_PRICE_SCALE, reason);
  return decimalToMoney(decimal, { code: 'USD', scale: Math.max(2, places) });
}

function parseSize(value: unknown): TradeOrderSize {
  if (typeof value !== 'object' || value === null) {
    throw new Error('invalid-trade-order-size');
  }
  const { kind, quantity, amount }: Record<string, unknown> = { ...value };
  if (kind === 'shares') {
    const { decimal, places } = positiveDecimal(
      quantity,
      MAX_QUANTITY_SCALE,
      'invalid-trade-order-size',
    );
    const [whole, fraction = ''] = decimal.split('.');
    const units = BigInt(whole + fraction.slice(0, places).padEnd(places, '0'));
    return {
      kind: 'shares',
      quantity: {
        units: units.toString(),
        scale: places,
      } satisfies PortfolioQuantity,
    };
  }
  if (kind === 'amount') {
    // Dollars and cents: a broker takes a dollar amount to the cent.
    const { decimal } = positiveDecimal(amount, 2, 'invalid-trade-order-size');
    return {
      kind: 'amount',
      amount: decimalToMoney(decimal, { code: 'USD', scale: 2 }),
    };
  }
  throw new Error('invalid-trade-order-size');
}

function parseTrail(value: unknown): TradeOrderTrail {
  if (typeof value !== 'object' || value === null) {
    throw new Error('invalid-trade-order-trail');
  }
  const { kind, amount, percent }: Record<string, unknown> = { ...value };
  if (kind === 'amount') {
    return { kind, amount: parsePrice(amount, 'invalid-trade-order-trail') };
  }
  if (kind === 'percent') {
    const { decimal } = positiveDecimal(
      percent,
      2,
      'invalid-trade-order-trail',
    );
    if (Number(decimal) >= 100) throw new Error('invalid-trade-order-trail');
    // Kept as written, without the zeros that say nothing.
    const normal = decimal.includes('.')
      ? decimal.replace(/0+$/, '').replace(/\.$/, '')
      : decimal;
    return { kind, percent: normal.replace(/^0+(?=\d)/, '') };
  }
  throw new Error('invalid-trade-order-trail');
}

/** The order type with exactly the prices it needs; others are dropped. */
function parsePricing(
  type: TradeOrderType,
  draft: Partial<Record<keyof TradeOrderDraft, unknown>>,
): TradeOrderPricing {
  const limit = () => parsePrice(draft.limitPrice, 'invalid-trade-order-limit');
  const stop = () => parsePrice(draft.stopPrice, 'invalid-trade-order-stop');
  switch (type) {
    case 'market':
      return { type };
    case 'limit':
      return { type, limit: limit() };
    case 'stop':
      return { type, stop: stop() };
    case 'stop-limit':
      return { type, stop: stop(), limit: limit() };
    case 'trailing-stop':
      return { type, trail: parseTrail(draft.trail) };
    default: {
      const unknown: never = type;
      throw new Error(`invalid-trade-order-type ${String(unknown)}`);
    }
  }
}

function parseDate(value: unknown, reason: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(reason);
  }
  const time = Date.parse(`${value}T00:00:00Z`);
  if (
    Number.isNaN(time) ||
    new Date(time).toISOString().slice(0, 10) !== value
  ) {
    throw new Error(reason);
  }
  return value;
}

function parseTimeInForce(
  draft: Partial<Record<keyof TradeOrderDraft, unknown>>,
): TradeOrderTimeInForce {
  const kind = oneOf(
    TIMES_IN_FORCE,
    draft.timeInForce,
    'invalid-trade-order-time-in-force',
  );
  if (kind !== 'good-till') return { kind };
  return {
    kind,
    date: parseDate(draft.goodTill, 'invalid-trade-order-good-till'),
  };
}

/** An ISO time, kept to the millisecond as `Date` writes it. */
function parseTime(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.length > 40) {
    throw new Error('invalid-trade-order-placed-at');
  }
  const time = Date.parse(value);
  if (Number.isNaN(time) || !/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    throw new Error('invalid-trade-order-placed-at');
  }
  return new Date(time).toISOString();
}

function parseText(value: unknown, reason: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new Error(reason);
  const text = value.trim();
  if (text.length > MAX_TEXT_LENGTH) throw new Error(reason);
  return text || null;
}

/** The broker's order number as printed: letters, digits and dashes. */
function parseBrokerOrderId(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw new Error('invalid-trade-order-broker-id');
  }
  const id = value.trim().toUpperCase();
  if (!id) return null;
  if (
    id.length > MAX_BROKER_ORDER_ID_LENGTH ||
    !/^[A-Z0-9][A-Z0-9-]*$/.test(id)
  ) {
    throw new Error('invalid-trade-order-broker-id');
  }
  return id;
}

function parseId(value: unknown, reason: string): string {
  if (typeof value !== 'string' || !value || value.length > 64) {
    throw new Error(reason);
  }
  return value;
}

/** An order as entered, ready to keep; nothing here is worked out. */
export type ParsedTradeOrder = {
  accountId: string;
  symbol: string;
  assetType: MarketAssetType | null;
  side: TradeOrderSide;
  size: TradeOrderSize;
  pricing: TradeOrderPricing;
  timeInForce: TradeOrderTimeInForce;
  status: TradeOrderHandStatus;
  placedAt: string | null;
  brokerOrderId: string | null;
  rationale: string | null;
  notes: string | null;
  watchlistItemId: string | null;
};

/** What a person entered for an order, checked field by field. */
export function parseOrderDraft(value: unknown): ParsedTradeOrder {
  if (typeof value !== 'object' || value === null) {
    throw new Error('invalid-trade-order');
  }
  const draft: Partial<Record<keyof TradeOrderDraft, unknown>> = value;
  const symbol = parseSymbol(draft.symbol);
  if (!symbol) throw new Error('invalid-trade-order-symbol');
  const type = oneOf(TYPES, draft.type, 'invalid-trade-order-type');
  const status = oneOf(
    HAND_STATUSES,
    draft.status,
    'invalid-trade-order-status',
  );
  const placedAt = parseTime(draft.placedAt);
  return {
    accountId: parseId(draft.accountId, 'invalid-trade-order-account'),
    symbol,
    assetType: parseAssetType(draft.assetType),
    side: oneOf(SIDES, draft.side, 'invalid-trade-order-side'),
    size: parseSize(draft.size),
    pricing: parsePricing(type, draft),
    timeInForce: parseTimeInForce(draft),
    status,
    // A plan has not been placed: a time entered for it means nothing yet.
    placedAt: status === 'planned' ? null : placedAt,
    brokerOrderId: parseBrokerOrderId(draft.brokerOrderId),
    rationale: parseText(draft.rationale, 'invalid-trade-order-rationale'),
    notes: parseText(draft.notes, 'invalid-trade-order-notes'),
    watchlistItemId:
      draft.watchlistItemId === null || draft.watchlistItemId === undefined
        ? null
        : parseId(draft.watchlistItemId, 'invalid-trade-order-watchlist-item'),
  };
}

const SESSION_CLOSES = '16:00';

function isTradingDay(date: string) {
  return tradingDayOf(date, 'USD') === date;
}
function nextTradingDay(date: string) {
  let day = dayAfter(date);
  while (!isTradingDay(day)) day = dayAfter(day);
  return day;
}

/**
 * The last trading day an order is good for, or null when it has none here
 * (good till cancelled). A day order placed after the close, or on a day
 * the market is shut, is for the next session.
 */
export function lastTradingDay(
  timeInForce: TradeOrderTimeInForce,
  placedAt: string,
): string | null {
  switch (timeInForce.kind) {
    case 'gtc':
      return null;
    case 'good-till':
      return tradingDayOf(timeInForce.date, 'USD');
    case 'day': {
      const time = Date.parse(placedAt);
      const day = newYorkDay(time);
      return isTradingDay(day) && time < newYorkTime(day, SESSION_CLOSES)
        ? day
        : nextTradingDay(day);
    }
    default: {
      const unknown: never = timeInForce;
      throw new Error(`unknown time in force ${JSON.stringify(unknown)}`);
    }
  }
}

/**
 * Whether an order still marked as placed (or part filled) is past the
 * close of its last trading day: the broker has most likely expired it.
 * Worked out on each read and never stored, since only the broker knows.
 */
export function isLikelyExpired(
  order: {
    status: TradeOrderStatus;
    placedAt: string | null;
    timeInForce: TradeOrderTimeInForce;
  },
  now: Date,
): boolean {
  if (order.status !== 'placed' && order.status !== 'partially-filled') {
    return false;
  }
  if (!order.placedAt) return false;
  const last = lastTradingDay(order.timeInForce, order.placedAt);
  return last !== null && now.getTime() >= newYorkTime(last, SESSION_CLOSES);
}
