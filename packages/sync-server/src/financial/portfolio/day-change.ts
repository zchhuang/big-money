import type { PortfolioDayChange } from '@actual-app/core/types/models';

import type { Currency } from '#financial/models';

import { coversPeriod } from './flows';
import type {
  Activity,
  ActivityCoverage,
  DailyClose,
  Position,
  Security,
} from './models';
import { dayBefore, previousTradingDay, tradingDayOf } from './trading-days';
import { holdingValue } from './valuation';

// What a position gained or lost on its price's day (W5.1). Pure.

export type DayChangeInputs = {
  /** Each security's closes, oldest first. */
  closes: ReadonlyMap<string, readonly DailyClose[]>;
  holdingIds: ReadonlyMap<string, string>;
  /** The days each holding's share count was changed by its issuer. */
  splits: ReadonlyMap<string, readonly string[]>;
};

const SPLITS = new Set(['split', 'stock distribution', 'spin off', 'merger']);

export function closesBySecurity(
  closes: readonly DailyClose[],
): DayChangeInputs['closes'] {
  const bySecurity = new Map<string, DailyClose[]>();
  for (const close of closes) {
    const kept = bySecurity.get(close.securityId);
    if (kept) kept.push(close);
    else bySecurity.set(close.securityId, [close]);
  }
  return bySecurity;
}

/** The splits any broker reported, by holding: one may report it first. */
export function splitsByHolding(
  activity: readonly Activity[],
  holdingIds: ReadonlyMap<string, string>,
): DayChangeInputs['splits'] {
  const splits = new Map<string, string[]>();
  for (const { securityId, subtype, date } of activity) {
    if (!securityId || !subtype || !SPLITS.has(subtype)) continue;
    const id = holdingIds.get(securityId) ?? securityId;
    splits.set(id, [...(splits.get(id) ?? []), date]);
  }
  return splits;
}

// Crypto trades every day.
function isAlwaysOpen(security: Security | undefined) {
  return security?.type === 'cryptocurrency';
}

/**
 * The date of the position's price: its own, or when a broker sends none,
 * the latest close's when the two prices are equal.
 */
function priceDate(
  { price, priceAsOf }: Position,
  latest: DailyClose | undefined,
): string | null {
  if (!price) return null;
  if (priceAsOf) return priceAsOf;
  return latest &&
    latest.price.code === price.code &&
    latest.price.units === price.units &&
    latest.price.scale === price.scale
    ? latest.day
    : null;
}

/**
 * The trading day the position's price is from. A price dated again on a
 * weekend or a holiday is still the last trading day's.
 */
export function pricedOn(
  position: Position,
  security: Security | undefined,
  closes: DayChangeInputs['closes'],
): string | null {
  const date = priceDate(position, closes.get(position.securityId)?.at(-1));
  if (!date || !position.price) return null;
  return isAlwaysOpen(security)
    ? date
    : tradingDayOf(date, position.price.code);
}

/**
 * The position at its price less the same shares at the close before. Null
 * is unknown, never zero: no dated price, no close kept for the trading day
 * before (the first day, or a day the server was off), a split since, after
 * which the two prices are not for the same share, or activity that cannot
 * say there was none: `coverage` is the position's connection's, and
 * `heldAt` when the position was first read as it is.
 */
export function dayChange(
  position: Position,
  security: Security | undefined,
  currency: Currency,
  { closes, holdingIds, splits }: DayChangeInputs,
  coverage: ActivityCoverage | undefined,
  heldAt: string,
): PortfolioDayChange | null {
  const { price } = position;
  if (!price) return null;
  const kept = closes.get(position.securityId) ?? [];
  const dated = priceDate(position, kept.at(-1));
  const on = pricedOn(position, security, closes);
  if (!dated || !on) return null;
  const tradedOn = (day: string) =>
    isAlwaysOpen(security) ? day : tradingDayOf(day, price.code);
  const since = isAlwaysOpen(security)
    ? dayBefore(on)
    : previousTradingDay(on, price.code);
  const before = kept.filter(({ day }) => tradedOn(day) === since).at(-1);
  if (!before) return null;
  if (!coversPeriod(coverage, { from: since, to: dated }, heldAt)) return null;
  // One dated the day of the earlier close can be in the later price only,
  // and a broker may date one after the price that already shows it.
  const isSplit = splits
    .get(holdingIds.get(position.securityId) ?? position.securityId)
    ?.some(date => date >= since);
  if (isSplit) return null;
  const now = holdingValue(position.quantity, price, position.side, currency);
  const then = holdingValue(
    position.quantity,
    before.price,
    position.side,
    currency,
  );
  if (!now || !then) return null;
  return {
    on,
    since,
    amount: {
      ...now,
      minor: (BigInt(now.minor) - BigInt(then.minor)).toString(),
    },
    previousValue: then,
  };
}
