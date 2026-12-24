import type {
  PortfolioBasis,
  PortfolioHolding,
  PortfolioValuePoint,
} from '@actual-app/core/types/models';

import type { Currency, Money } from '#financial/models';

import type { BasedPosition } from './derived-basis';
import type {
  HoldingSnapshot,
  Position,
  Price,
  Quantity,
  Security,
} from './models';
import { snapshotChanges } from './selection';
import { marketDate } from './trading-days';

// Pure valuation of holdings snapshots (W5.1; W5 plan, section 4). Every
// money figure is exact integer arithmetic. The order is fixed: each
// holding's quantity × price is computed exactly, rounded once to the
// currency's minor unit, half away from zero; totals are sums of those
// rounded values, so a total always equals the rows a user sees. No SQL, no
// clock.

/**
 * `value` × 10^-scale, to `target` decimals, half away from zero. A value
 * with fewer decimals is padded.
 */
export function roundHalfAwayFromZero(
  value: bigint,
  scale: number,
  target: number,
): bigint {
  if (scale <= target) return value * 10n ** BigInt(target - scale);
  const divisor = 10n ** BigInt(scale - target);
  const magnitude = value < 0n ? -value : value;
  let rounded = magnitude / divisor;
  if ((magnitude % divisor) * 2n >= divisor) rounded += 1n;
  return value < 0n ? -rounded : rounded;
}

function money(currency: Currency, minor: bigint): Money {
  return {
    code: currency.code,
    scale: currency.scale,
    minor: minor.toString(),
  };
}
function sameCurrency(value: Money, currency: Currency) {
  return value.code === currency.code && value.scale === currency.scale;
}

/**
 * Quantity × price in the account's currency, rounded once; negative for a
 * short. Null when the price is in another currency.
 */
export function holdingValue(
  quantity: Quantity,
  price: Price,
  side: Position['side'],
  currency: Currency,
): Money | null {
  if (price.code !== currency.code) return null;
  const exact = BigInt(quantity.units) * BigInt(price.units);
  const rounded = roundHalfAwayFromZero(
    exact,
    quantity.scale + price.scale,
    currency.scale,
  );
  return money(currency, side === 'short' ? -rounded : rounded);
}

// The broker's value for a short position may come with either sign; it is
// compared as a debt.
function brokerValue(position: Position, currency: Currency) {
  if (!position.value || !sameCurrency(position.value, currency)) return null;
  const minor = BigInt(position.value.minor);
  const magnitude = minor < 0n ? -minor : minor;
  return position.side === 'short' ? -magnitude : minor;
}

/** What a position is worth: its own price first, then the broker's value. */
export function positionValue(
  position: Position,
  currency: Currency,
): { value: bigint | null; valueFrom: PortfolioHolding['valueFrom'] } {
  const fromPrice =
    position.price &&
    holdingValue(position.quantity, position.price, position.side, currency);
  if (fromPrice) return { value: BigInt(fromPrice.minor), valueFrom: 'price' };
  const reported = brokerValue(position, currency);
  return { value: reported, valueFrom: reported === null ? null : 'broker' };
}

/**
 * Where a position's cost comes from: the broker's when it sends one, else
 * what its trades say (derived-basis.ts). A position no one worked out has
 * none.
 */
export function basisOf(position: BasedPosition): PortfolioBasis {
  const { derived } = position;
  if (!derived) {
    return position.costBasis
      ? { source: 'broker' }
      : { source: 'unknown', gap: { reason: 'no-history' } };
  }
  switch (derived.source) {
    case 'derived':
      return { source: 'derived', since: derived.since };
    case 'partial':
      return {
        source: 'partial',
        cost: derived.cost,
        quantity: derived.quantity,
        gap: derived.gap,
      };
    default:
      return { source: 'unknown', gap: derived.gap };
  }
}

function isCashSecurity(security: Security | undefined) {
  return security?.type === 'cash' || security?.isCashEquivalent === true;
}

/** `numerator` / `denominator`, rounded half away from zero. */
export function divideHalfAwayFromZero(numerator: bigint, denominator: bigint) {
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  let quotient = n / d;
  if ((n % d) * 2n >= d) quotient += 1n;
  return negative ? -quotient : quotient;
}

/** Percent of `total`, to 2 decimals; null for a zero total. */
function weightOf(value: bigint, total: bigint) {
  if (total === 0n) return null;
  return Number(divideHalfAwayFromZero(value * 10000n, total)) / 100;
}

/**
 * A position to value. `brokerPrice` is the broker's own price when a newer
 * close stands in for it (`atNewestPrice`): the broker's figures are checked
 * at its own price.
 */
export type ValuedPosition = BasedPosition & { brokerPrice?: Price };

/** A holding's own figures, before it is compared with anything else. */
export type ValuedHolding = Omit<
  PortfolioHolding,
  'holdingId' | 'pricedOn' | 'dayChange' | 'dayChangeGap' | 'isSplitSuspected'
>;

export type SnapshotValuation = {
  holdings: ValuedHolding[];
  /**
   * Sum of the known values; partial when `unknownValues` > 0. Null when
   * no holding's value is known: unknown, never zero.
   */
  total: Money | null;
  /**
   * The same at the broker's own prices, to check against its account
   * total. Null with `total`.
   */
  brokerTotal: Money | null;
  /** Null with `total`. */
  cash: Money | null;
  /** Null when no holding's gain is known; partial when `unknownBasis` > 0. */
  unrealizedGain: Money | null;
  unknownValues: number;
  /** Non-cash holdings whose gain is known. */
  knownBasis: number;
  unknownBasis: number;
  /** Of `knownBasis`, those whose cost is calculated from trades. */
  derivedBasis: number;
  /** Of `unknownBasis`, those whose cost is known for some shares. */
  partialBasis: number;
  holdingBreaks: number;
  priceAsOf: string | null;
};

/** Orders amounts of one scale, largest first and unknown last. */
export function largestFirst(a: Money | null, b: Money | null) {
  const left = a ? BigInt(a.minor) : null;
  const right = b ? BigInt(b.minor) : null;
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left > right ? -1 : 1;
}

/** Values every position of a snapshot in the account's currency. */
export function valueSnapshot(
  positions: readonly ValuedPosition[],
  securities: ReadonlyMap<string, Security>,
  currency: Currency,
): SnapshotValuation {
  let total = 0n;
  let brokerTotal = 0n;
  let cash = 0n;
  let gain = 0n;
  let unknownValues = 0;
  let knownBasis = 0;
  let unknownBasis = 0;
  let derivedBasis = 0;
  let partialBasis = 0;
  let holdingBreaks = 0;
  let priceAsOf: string | null = null;
  const rows = positions.map(position => {
    const security = securities.get(position.securityId);
    const isCash = isCashSecurity(security);
    const reported = brokerValue(position, currency);
    const { value, valueFrom } = positionValue(position, currency);
    const asSent = position.brokerPrice
      ? positionValue({ ...position, price: position.brokerPrice }, currency)
      : { value, valueFrom };
    let valueBreak: bigint | null = null;
    if (
      asSent.valueFrom === 'price' &&
      asSent.value !== null &&
      reported !== null
    ) {
      const difference = asSent.value - reported;
      if (difference > 1n || difference < -1n) {
        valueBreak = difference;
        holdingBreaks++;
      }
    }
    if (value === null) {
      unknownValues++;
    } else {
      total += value;
      if (isCash) cash += value;
    }
    if (asSent.value !== null) brokerTotal += asSent.value;
    // Unknown basis is unknown gain, never zero. A short's basis sign is
    // not settled until lots (W5.3), so its gain is unknown too.
    let unrealizedGain: bigint | null = null;
    if (!isCash) {
      if (
        value !== null &&
        position.side === 'long' &&
        position.costBasis &&
        sameCurrency(position.costBasis, currency)
      ) {
        unrealizedGain = value - BigInt(position.costBasis.minor);
        gain += unrealizedGain;
        knownBasis++;
        if (position.derived?.source === 'derived') derivedBasis++;
      } else {
        unknownBasis++;
        if (position.derived?.source === 'partial') partialBasis++;
      }
    }
    if (
      position.priceAsOf &&
      (priceAsOf === null || position.priceAsOf < priceAsOf)
    ) {
      priceAsOf = position.priceAsOf;
    }
    return {
      position,
      security,
      isCash,
      value,
      valueFrom,
      valueBreak,
      unrealizedGain,
    };
  });
  const holdings: ValuedHolding[] = rows.map(row => ({
    securityId: row.position.securityId,
    name: row.security?.name ?? null,
    ticker: row.security?.ticker ?? null,
    type: row.security?.type ?? 'other',
    subtype: row.security?.subtype ?? null,
    isCash: row.isCash,
    side: row.position.side,
    quantity: row.position.quantity,
    price: row.position.price,
    priceAsOf: row.position.priceAsOf,
    value: row.value === null ? null : money(currency, row.value),
    valueFrom: row.valueFrom,
    costBasis: row.position.costBasis,
    basis: row.isCash ? null : basisOf(row.position),
    unrealizedGain:
      row.unrealizedGain === null ? null : money(currency, row.unrealizedGain),
    weight: row.value === null ? null : weightOf(row.value, total),
    valueBreak:
      row.valueBreak === null ? null : money(currency, row.valueBreak),
  }));
  // Largest first, so the screen reads from what matters.
  holdings.sort((a, b) => largestFirst(a.value, b.value));
  // A snapshot with holdings and not one value known has an unknown total,
  // not a zero one. An empty snapshot is a known zero.
  const isUnknown = positions.length > 0 && unknownValues === positions.length;
  return {
    holdings,
    total: isUnknown ? null : money(currency, total),
    brokerTotal: isUnknown ? null : money(currency, brokerTotal),
    cash: isUnknown ? null : money(currency, cash),
    // No known gain is an unknown gain, never zero.
    unrealizedGain: knownBasis === 0 ? null : money(currency, gain),
    unknownValues,
    knownBasis,
    unknownBasis,
    derivedBasis,
    partialBasis,
    holdingBreaks,
    priceAsOf,
  };
}

/**
 * The account's value on each day its current snapshot changed: the
 * snapshot `currentSnapshot` picks at each moment one was first or last
 * read (selection.ts). Days are New York dates (`marketDate`), so an
 * evening read in America is not the next day. Several changes in one day keep the
 * last with every holding valued, else the last: a later read with a
 * holding unpriced never replaces a complete one that day (its point is
 * then marked by `unknownValues`). A day that ends on the previous point's
 * snapshot adds no point. So the last point is the snapshot the overview
 * shows, unless that read is incomplete and an earlier one today was not.
 */
export function valueHistory(
  snapshots: readonly HoldingSnapshot[],
  securities: ReadonlyMap<string, Security>,
  currency: Currency,
): PortfolioValuePoint[] {
  return valueDays(snapshots, securities, currency).map(
    ({ date, total, unknownValues }) => ({ date, value: total, unknownValues }),
  );
}

/** The points of `valueHistory`, each with the snapshot it values. */
export function valueDays(
  snapshots: readonly HoldingSnapshot[],
  securities: ReadonlyMap<string, Security>,
  currency: Currency,
): Array<{
  date: string;
  snapshot: HoldingSnapshot;
  total: Money | null;
  unknownValues: number;
  /** The holdings with no value, in a fixed order. */
  unvalued: string[];
}> {
  const valued = new Map<HoldingSnapshot, ReturnType<typeof valueSnapshot>>();
  const value = (snapshot: HoldingSnapshot) => {
    let known = valued.get(snapshot);
    if (!known) {
      known = valueSnapshot(snapshot.positions, securities, currency);
      valued.set(snapshot, known);
    }
    return known;
  };
  const byDate = new Map<string, HoldingSnapshot>();
  for (const { at, snapshot } of snapshotChanges(snapshots)) {
    const date = marketDate(at);
    const kept = byDate.get(date);
    if (
      kept &&
      value(kept).unknownValues === 0 &&
      value(snapshot).unknownValues > 0
    ) {
      continue;
    }
    byDate.set(date, snapshot);
  }
  const points: ReturnType<typeof valueDays> = [];
  let previous: HoldingSnapshot | null = null;
  for (const [date, snapshot] of byDate) {
    if (snapshot === previous) continue;
    previous = snapshot;
    const { total, unknownValues, holdings } = value(snapshot);
    points.push({
      date,
      snapshot,
      total,
      unknownValues,
      unvalued: holdings
        .filter(holding => holding.value === null)
        .map(({ securityId }) => securityId)
        .sort(),
    });
  }
  return points;
}
