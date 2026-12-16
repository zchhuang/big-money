import type { PortfolioDayChange } from '@actual-app/core/types/models';

import type { Currency } from '#financial/models';

import { addsUp, heldIn, isSameCount, listsCash } from './checkpoints';
import type { Books } from './checkpoints';
import { coversPeriod, datedBetween, recordsOf } from './flows';
import type {
  Activity,
  ActivityCoverage,
  DailyClose,
  HoldingSnapshot,
  Position,
  Security,
} from './models';
import { isSplitRecord, isSplitSizedPrice } from './split-size';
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
    if (!securityId || !isSplitRecord({ subtype })) continue;
    const id = holdingIds.get(securityId) ?? securityId;
    splits.set(id, [...(splits.get(id) ?? []), date]);
  }
  return splits;
}

// Crypto trades every day, and does not split.
export function isAlwaysOpen(security: Security | undefined) {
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
 * The reads to count shares in, from the last before any with the price of
 * `since` or later, as a broker can show a split's new count a read before its
 * new price. The oldest there is when every read has one.
 */
function readsSinceClose(
  reads: readonly HoldingSnapshot[],
  { securityId, side }: Position,
  security: Security | undefined,
  closes: DayChangeInputs['closes'],
  since: string,
): HoldingSnapshot[] {
  const index = reads.findIndex(({ positions }) =>
    positions.some(entry => {
      if (entry.securityId !== securityId || entry.side !== side) return false;
      const on = pricedOn(entry, security, closes);
      return on !== null && on >= since;
    }),
  );
  return reads.slice(Math.max(index - 1, 0));
}

/**
 * Whether the share count is the same in all these reads, or everything in
 * the account adds up from the first to the last (`addsUp`). Otherwise the
 * count may have changed by a split the broker has not posted.
 */
function isCountKnown(
  reads: readonly HoldingSnapshot[],
  { securityId }: Position,
  activity: readonly Activity[],
  books: Books,
): boolean {
  const id = books.holdingIds.get(securityId) ?? securityId;
  const held = reads.map(read => heldIn(read, books));
  const first = held[0];
  const last = held[held.length - 1];
  const count = (entry: typeof first) => entry.shares.get(id) ?? 0n;
  if (held.every(entry => isSameCount(count(first), count(entry)))) return true;
  const dayOf = (read: HoldingSnapshot) =>
    new Date(read.observedAt).toISOString().slice(0, 10);
  const now = reads[reads.length - 1];
  return addsUp(
    first,
    last,
    datedBetween(recordsOf(activity, now.source), dayOf(reads[0]), dayOf(now)),
    books,
  );
}

/**
 * The two days a position's change is between, and the close kept for the
 * earlier one. Null with no dated price, or no such close.
 */
function closeBefore(
  position: Position,
  security: Security | undefined,
  closes: DayChangeInputs['closes'],
) {
  const { price } = position;
  const kept = closes.get(position.securityId) ?? [];
  const dated = priceDate(position, kept.at(-1));
  const on = pricedOn(position, security, closes);
  if (!price || !dated || !on) return null;
  const tradedOn = (day: string) =>
    isAlwaysOpen(security) ? day : tradingDayOf(day, price.code);
  const since = isAlwaysOpen(security)
    ? dayBefore(on)
    : previousTradingDay(on, price.code);
  const before = kept.filter(({ day }) => tradedOn(day) === since).at(-1);
  return before ? { price, dated, on, since, before: before.price } : null;
}

// One dated the day of the earlier close can be in the later price only,
// and a broker may date one after the price that already shows it.
function isSplitSince(
  since: string,
  { securityId }: Position,
  { holdingIds, splits }: DayChangeInputs,
) {
  return (splits.get(holdingIds.get(securityId) ?? securityId) ?? []).some(
    date => date >= since,
  );
}

/**
 * Whether the price moved by about the size of a split that no broker has
 * reported. The new share count may still be to come, so the value can be
 * wrong.
 */
export function isSplitSuspected(
  position: Position,
  securities: ReadonlyMap<string, Security>,
  inputs: DayChangeInputs,
): boolean {
  const security = securities.get(position.securityId);
  const found = closeBefore(position, security, inputs.closes);
  return (
    found !== null &&
    !isAlwaysOpen(security) &&
    !isSplitSince(found.since, position, inputs) &&
    isSplitSizedPrice(found.before, found.price)
  );
}

/**
 * The position at its price less the same shares at the close before. Null
 * is unknown, never zero: no dated price, no close kept for the trading day
 * before (the first day, or a day the server was off), a split since, after
 * which the two prices are not for the same share, or activity that cannot
 * say there was none. `coverage` is the position's connection's, and
 * `reads` its account's snapshots from there, oldest first and ending with the
 * one that holds the position. A share count that changed must add up too
 * (`isCountKnown`). A price that moved by the size of a split may be one whose
 * shares and record are still to come.
 */
export function dayChange(
  position: Position,
  securities: ReadonlyMap<string, Security>,
  currency: Currency,
  inputs: DayChangeInputs,
  coverage: ActivityCoverage | undefined,
  reads: readonly HoldingSnapshot[],
  activity: readonly Activity[],
): PortfolioDayChange | null {
  const { closes, holdingIds } = inputs;
  const security = securities.get(position.securityId);
  const held = reads.at(-1);
  const found = closeBefore(position, security, closes);
  if (!held || !found) return null;
  const { price, dated, on, since, before } = found;
  if (!coversPeriod(coverage, { from: since, to: dated }, held.observedAt)) {
    return null;
  }
  if (
    !isCountKnown(
      readsSinceClose(reads, position, security, closes, since),
      position,
      activity,
      {
        securities,
        holdingIds,
        currency,
        hasCash: listsCash(reads, securities),
      },
    )
  ) {
    return null;
  }
  if (
    isSplitSince(since, position, inputs) ||
    isSplitSuspected(position, securities, inputs)
  ) {
    return null;
  }
  const now = holdingValue(position.quantity, price, position.side, currency);
  const then = holdingValue(position.quantity, before, position.side, currency);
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
