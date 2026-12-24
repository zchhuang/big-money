import type {
  MarketAssetType,
  PortfolioMoney,
  PortfolioQuantity,
  TradeOrder,
  TradeOrderDraft,
  TradeOrderHandStatus,
  TradeOrderSide,
  TradeOrderStatus,
  TradeOrderTimeInForce,
  TradeOrderType,
} from '@actual-app/core/types/models';

import { decimalOfMoney } from './watchlistText';

/**
 * The order form's fields, as text the person types. Every price stays the
 * text they entered until the server reads it exactly; nothing is a float.
 */
export type TradeOrderFields = {
  accountId: string;
  symbol: string;
  assetType: MarketAssetType | null;
  side: TradeOrderSide;
  sizeKind: 'shares' | 'amount';
  quantity: string;
  amount: string;
  type: TradeOrderType;
  limitPrice: string;
  stopPrice: string;
  trailKind: 'amount' | 'percent';
  trail: string;
  timeInForce: TradeOrderTimeInForce['kind'];
  goodTill: string;
  status: TradeOrderHandStatus;
  /** A `datetime-local` value in the viewer's time; blank means now. */
  placedAt: string;
  brokerOrderId: string;
  rationale: string;
  notes: string;
  watchlistItemId: string | null;
};

/** What a new order starts from: a plan to buy, at market, for the day. */
export function newOrderFields(prefill: {
  accountId: string;
  symbol: string;
  assetType: MarketAssetType | null;
  watchlistItemId: string | null;
}): TradeOrderFields {
  return {
    ...prefill,
    side: 'buy',
    sizeKind: 'shares',
    quantity: '',
    amount: '',
    type: 'market',
    limitPrice: '',
    stopPrice: '',
    trailKind: 'percent',
    trail: '',
    timeInForce: 'day',
    goodTill: '',
    status: 'planned',
    placedAt: '',
    brokerOrderId: '',
    rationale: '',
    notes: '',
  };
}

/** Exact decimal text of a quantity: `2.5`. */
export function decimalOfQuantity(quantity: PortfolioQuantity): string {
  const digits = quantity.units.padStart(quantity.scale + 1, '0');
  if (quantity.scale === 0) return digits;
  return `${digits.slice(0, -quantity.scale)}.${digits.slice(-quantity.scale)}`;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** An ISO time as a `datetime-local` value, in the viewer's time. */
export function localTimeOf(iso: string): string {
  const time = new Date(iso);
  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}T${pad(time.getHours())}:${pad(time.getMinutes())}`;
}

/** A `datetime-local` value as an ISO time, or null when blank or not one. */
export function isoTimeOf(local: string): string | null {
  if (!local.trim()) return null;
  const time = new Date(local);
  return Number.isNaN(time.getTime()) ? null : time.toISOString();
}

function isHandStatus(
  status: TradeOrderStatus,
): status is TradeOrderHandStatus {
  return (
    status === 'planned' ||
    status === 'placed' ||
    status === 'cancelled' ||
    status === 'rejected'
  );
}

const priceText = (money: PortfolioMoney) => decimalOfMoney(money);

/** An order's fields, to edit it. */
export function fieldsOfOrder(order: TradeOrder): TradeOrderFields {
  const { pricing, size, timeInForce } = order;
  const limit =
    pricing.type === 'limit' || pricing.type === 'stop-limit'
      ? priceText(pricing.limit)
      : '';
  const stop =
    pricing.type === 'stop' || pricing.type === 'stop-limit'
      ? priceText(pricing.stop)
      : '';
  const trail = pricing.type === 'trailing-stop' ? pricing.trail : null;
  return {
    accountId: order.accountId,
    symbol: order.symbol,
    assetType: order.assetType,
    side: order.side,
    sizeKind: size.kind,
    quantity: size.kind === 'shares' ? decimalOfQuantity(size.quantity) : '',
    amount: size.kind === 'amount' ? priceText(size.amount) : '',
    type: pricing.type,
    limitPrice: limit,
    stopPrice: stop,
    trailKind: trail?.kind ?? 'percent',
    trail: !trail
      ? ''
      : trail.kind === 'percent'
        ? trail.percent
        : priceText(trail.amount),
    timeInForce: timeInForce.kind,
    goodTill: timeInForce.kind === 'good-till' ? timeInForce.date : '',
    // A status a fill set is kept by the server whatever the form says.
    status: isHandStatus(order.status) ? order.status : 'placed',
    placedAt: order.placedAt ? localTimeOf(order.placedAt) : '',
    brokerOrderId: order.brokerOrderId ?? '',
    rationale: order.rationale ?? '',
    notes: order.notes ?? '',
    watchlistItemId: order.watchlistItemId,
  };
}

const orNull = (text: string) => text.trim() || null;

/** Which prices an order type asks for. */
export function pricesFor(type: TradeOrderType) {
  return {
    hasLimit: type === 'limit' || type === 'stop-limit',
    hasStop: type === 'stop' || type === 'stop-limit',
    hasTrail: type === 'trailing-stop',
  };
}

/** The fields as the server takes them; it checks every figure. */
export function draftOfFields(fields: TradeOrderFields): TradeOrderDraft {
  const { hasLimit, hasStop, hasTrail } = pricesFor(fields.type);
  return {
    accountId: fields.accountId,
    symbol: fields.symbol.trim().toUpperCase(),
    assetType: fields.assetType,
    side: fields.side,
    size:
      fields.sizeKind === 'shares'
        ? { kind: 'shares', quantity: fields.quantity.trim() }
        : { kind: 'amount', amount: fields.amount.trim() },
    type: fields.type,
    limitPrice: hasLimit ? fields.limitPrice.trim() : null,
    stopPrice: hasStop ? fields.stopPrice.trim() : null,
    trail: !hasTrail
      ? null
      : fields.trailKind === 'amount'
        ? { kind: 'amount', amount: fields.trail.trim() }
        : { kind: 'percent', percent: fields.trail.trim() },
    timeInForce: fields.timeInForce,
    goodTill: fields.timeInForce === 'good-till' ? fields.goodTill : null,
    status: fields.status,
    placedAt: fields.status === 'planned' ? null : isoTimeOf(fields.placedAt),
    brokerOrderId: orNull(fields.brokerOrderId),
    rationale: orNull(fields.rationale),
    notes: orNull(fields.notes),
    watchlistItemId: fields.watchlistItemId,
  };
}

/** Planned, placed and part-filled orders are still open. */
export function isOpenOrder(order: Pick<TradeOrder, 'status'>): boolean {
  return (
    order.status === 'planned' ||
    order.status === 'placed' ||
    order.status === 'partially-filled'
  );
}
