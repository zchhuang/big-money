import type {
  PortfolioDayChange,
  PortfolioDayChangeGap,
} from '@actual-app/core/types/models';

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
  Price,
  Security,
} from './models';
import { isSplitRecord, isSplitSizedPrice } from './split-size';
import {
  marketDate,
  previousTradingDay,
  sessionOpenedBy,
  tradingDayOf,
  tradingDaysBetween,
} from './trading-days';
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
 * the latest close's when the two prices are equal. A price that differs
 * from that close is newer than it: when the read was made before a second
 * trading day after the close had opened in New York, it can only be from
 * the next one, so it is dated that day. Otherwise its day is not known.
 */
function priceDate(
  { price, priceAsOf }: Position,
  latest: DailyClose | undefined,
  security: Security | undefined,
  observedAt?: string,
): string | null {
  if (!price) return null;
  if (priceAsOf) return priceAsOf;
  if (!latest || latest.price.code !== price.code) return null;
  if (
    latest.price.units === price.units &&
    latest.price.scale === price.scale
  ) {
    return latest.day;
  }
  // Only the US market's hours are known, and crypto has no close.
  if (!observedAt || price.code !== 'USD' || isAlwaysOpen(security)) {
    return null;
  }
  const opened = sessionOpenedBy(observedAt);
  const closed = tradingDayOf(latest.day, price.code);
  return opened > closed && previousTradingDay(opened, price.code) === closed
    ? opened
    : null;
}

/**
 * The position at the newest price known for it. A broker can send an old
 * price again under a new date, while the source's close for that day has
 * moved on. A close kept from the trading day of the position's price, or a
 * later one, is at least as new: a price dated a day is from no later than
 * that day's close. The position then takes that close and its date, and
 * keeps the broker's own as `brokerPrice`, which its figures are checked
 * against. A price whose day is not known keeps it (`priceDate`), as do
 * crypto, which has no close, and a price in another currency.
 */
export function atNewestPrice<P extends Position>(
  position: P,
  security: Security | undefined,
  closes: DayChangeInputs['closes'],
  observedAt?: string,
): P & { brokerPrice?: Price } {
  const { price } = position;
  const latest = closes.get(position.securityId)?.at(-1);
  if (
    !price ||
    !latest ||
    isAlwaysOpen(security) ||
    latest.price.code !== price.code ||
    (latest.price.units === price.units && latest.price.scale === price.scale)
  ) {
    return position;
  }
  const dated = priceDate(position, latest, security, observedAt);
  if (
    !dated ||
    tradingDayOf(latest.day, price.code) < tradingDayOf(dated, price.code)
  ) {
    return position;
  }
  return {
    ...position,
    price: latest.price,
    priceAsOf: latest.day,
    brokerPrice: price,
  };
}

/**
 * The trading day the position's price is from. A price dated again on a
 * weekend or a holiday is still the last trading day's.
 */
export function pricedOn(
  position: Position,
  security: Security | undefined,
  closes: DayChangeInputs['closes'],
  observedAt?: string,
): string | null {
  const date = priceDate(
    position,
    closes.get(position.securityId)?.at(-1),
    security,
    observedAt,
  );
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
  const index = reads.findIndex(({ positions, observedAt }) =>
    positions.some(entry => {
      if (entry.securityId !== securityId || entry.side !== side) return false;
      const on = pricedOn(entry, security, closes, observedAt);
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
  const dayOf = (read: HoldingSnapshot) => marketDate(read.observedAt);
  const now = reads[reads.length - 1];
  return addsUp(
    first,
    last,
    datedBetween(recordsOf(activity, now.source), dayOf(reads[0]), dayOf(now)),
    books,
  );
}

type CloseBefore =
  | {
      price: NonNullable<Position['price']>;
      dated: string;
      on: string;
      since: string;
      before: DailyClose['price'];
    }
  | { gap: PortfolioDayChangeGap };

/**
 * The two days a position's change is between, and the close kept for the
 * earlier one: the latest close from a trading day before the price's. It is
 * the trading day before when the server read that day; after a gap (the
 * server off, or a source that skipped a day), an older one, and the change
 * then covers every trading day since. Otherwise why there is none.
 */
function closeBefore(
  position: Position,
  security: Security | undefined,
  closes: DayChangeInputs['closes'],
  observedAt?: string,
): CloseBefore {
  const { price } = position;
  if (!price) return { gap: { reason: 'no-price' } };
  const kept = closes.get(position.securityId) ?? [];
  const dated = priceDate(position, kept.at(-1), security, observedAt);
  const on = pricedOn(position, security, closes, observedAt);
  if (!dated || !on) return { gap: { reason: 'no-price-date' } };
  const tradedOn = (day: string) =>
    isAlwaysOpen(security) ? day : tradingDayOf(day, price.code);
  const before = kept.filter(({ day }) => tradedOn(day) < on).at(-1);
  if (!before) {
    const first = kept.at(0);
    return {
      gap: {
        reason: 'first-close',
        firstClose: first ? tradedOn(first.day) : null,
      },
    };
  }
  return {
    price,
    dated,
    on,
    since: tradedOn(before.day),
    before: before.price,
  };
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
  observedAt?: string,
): boolean {
  const security = securities.get(position.securityId);
  const found = closeBefore(position, security, inputs.closes, observedAt);
  return (
    !('gap' in found) &&
    !isAlwaysOpen(security) &&
    !isSplitSince(found.since, position, inputs) &&
    isSplitSizedPrice(found.before, found.price)
  );
}

/** A day change, or why it is not known. */
export type DayChangeResult =
  | { dayChange: PortfolioDayChange; gap: null }
  | { dayChange: null; gap: PortfolioDayChangeGap };

/**
 * The position at its price less the same shares at the latest close from a
 * trading day before (`closeBefore`). Unknown, never zero, with a reason: no
 * price or no date for it, no close kept from before its day (the first day a
 * security is read), a split since, after which the two prices are not for
 * the same share, or activity that cannot say there was none. `coverage` is
 * the position's connection's, and `reads` its account's snapshots from
 * there, oldest first and ending with the one that holds the position. A
 * share count that changed must add up too (`isCountKnown`). A price that
 * moved by the size of a split may be one whose shares and record are still
 * to come.
 */
export function dayChangeOf(
  position: Position,
  securities: ReadonlyMap<string, Security>,
  currency: Currency,
  inputs: DayChangeInputs,
  coverage: ActivityCoverage | undefined,
  reads: readonly HoldingSnapshot[],
  activity: readonly Activity[],
): DayChangeResult {
  const unknown = (gap: PortfolioDayChangeGap) => ({
    dayChange: null,
    gap,
  });
  const { closes, holdingIds } = inputs;
  const security = securities.get(position.securityId);
  const held = reads.at(-1);
  const found = closeBefore(position, security, closes, held?.observedAt);
  if ('gap' in found) return unknown(found.gap);
  if (!held) return unknown({ reason: 'activity' });
  const { price, dated, on, since, before } = found;
  if (
    isSplitSince(since, position, inputs) ||
    isSplitSuspected(position, securities, inputs, held.observedAt)
  ) {
    return unknown({ reason: 'split' });
  }
  if (!coversPeriod(coverage, { from: since, to: dated }, held.observedAt)) {
    return unknown({ reason: 'activity' });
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
    return unknown({ reason: 'shares' });
  }
  const now = holdingValue(position.quantity, price, position.side, currency);
  const then = holdingValue(position.quantity, before, position.side, currency);
  if (!now || !then) return unknown({ reason: 'no-price' });
  return {
    dayChange: {
      on,
      since,
      sessions: isAlwaysOpen(security)
        ? daysBetween(since, on)
        : tradingDaysBetween(since, on, price.code),
      amount: {
        ...now,
        minor: (BigInt(now.minor) - BigInt(then.minor)).toString(),
      },
      previousValue: then,
    },
    gap: null,
  };
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

/** The day change alone: null when it is not known (`dayChangeOf`). */
export function dayChange(
  ...args: Parameters<typeof dayChangeOf>
): PortfolioDayChange | null {
  return dayChangeOf(...args).dayChange;
}
