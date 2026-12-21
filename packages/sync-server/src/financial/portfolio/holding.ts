import type {
  PortfolioClose,
  PortfolioHoldingHistory,
  PortfolioLot,
} from '@actual-app/core/types/models';

import type { Currency, Money } from '#financial/models';

import { isAlwaysOpen } from './day-change';
import type { DayChangeInputs } from './day-change';
import type { BasedPosition } from './derived-basis';
import type { HoldingSnapshot, Position, Security } from './models';
import { tradingDayOf } from './trading-days';
import {
  divideHalfAwayFromZero,
  positionValue,
  valueDays,
  valueSnapshot,
} from './valuation';

// One security at every account that holds it (W5.1): its tax lots, and what
// the shares held were worth and cost on each day. Pure.

function minorIn(currency: Currency, value: Money | null): bigint | null {
  return value && value.code === currency.code && value.scale === currency.scale
    ? BigInt(value.minor)
    : null;
}

/**
 * A position's lots, the oldest first. Each is worth its part of the
 * position's value, rounded so that lots for all its shares add up to it. A
 * source that sends none gives one line for the whole position, with no
 * purchase date.
 */
export function positionLots(
  position: BasedPosition,
  accountId: string,
  currency: Currency,
): PortfolioLot[] {
  const { side, taxLots, derived } = position;
  const isReported = taxLots.length > 0;
  // With no lots from the broker, the lots its trades give (W5.3).
  const derivedLots =
    !isReported && derived && derived.source !== 'unknown'
      ? derived.lots.map(lot => ({ ...lot, costBasis: lot.cost }))
      : null;
  const lots = isReported
    ? taxLots
    : (derivedLots ?? [
        {
          quantity: position.quantity,
          costBasis: position.costBasis,
          purchasedOn: null,
        },
      ]);
  const isDerived = derivedLots !== null;
  const money = (minor: bigint | null) =>
    minor === null
      ? null
      : {
          code: currency.code,
          scale: currency.scale,
          minor: minor.toString(),
        };
  // Stored lots have no order of their own: the oldest first, undated last.
  // Derived lots are in the order they were bought, the shares held before
  // the trades read first.
  const ordered = isDerived
    ? lots
    : [...lots].sort((a, b) =>
        (a.purchasedOn ?? '9999').localeCompare(b.purchasedOn ?? '9999'),
      );
  const whole = positionValue(position, currency).value;
  const scale = Math.max(
    ...[position, ...ordered].map(({ quantity }) => quantity.scale),
  );
  const sharesOf = ({ units, scale: own }: Position['quantity']) =>
    BigInt(units) * 10n ** BigInt(scale - own);
  const held = sharesOf(position.quantity);
  // What the first `shares` of them are worth. A lot is the step between two
  // of these, so the cents one lot's rounding gains, the next gives back.
  const worthOf = (shares: bigint) =>
    whole === null || held === 0n
      ? whole
      : divideHalfAwayFromZero(whole * shares, held);
  let counted = 0n;
  return ordered.map(({ quantity, costBasis, purchasedOn }) => {
    const before = worthOf(counted);
    counted += sharesOf(quantity);
    const after = worthOf(counted);
    const value =
      before === null || after === null
        ? null
        : held === 0n
          ? after
          : after - before;
    const cost = minorIn(currency, costBasis);
    return {
      accountId,
      side,
      isReported,
      isDerived,
      purchasedOn,
      quantity,
      cost: money(cost),
      value: money(value),
      // As a position's: a short's basis sign is not settled (W5.3).
      unrealizedGain: money(
        value !== null && cost !== null && side === 'long'
          ? value - cost
          : null,
      ),
    };
  });
}

/**
 * What the shares held were worth, and what they cost, on each day any of
 * the accounts changed: one series per currency. It starts on the first day
 * any were held. A value or cost that is not known for every part is null.
 */
export function holdingHistory(
  accounts: ReadonlyArray<{
    currency: Currency;
    snapshots: readonly HoldingSnapshot[];
  }>,
  isThis: (securityId: string) => boolean,
  securities: ReadonlyMap<string, Security>,
): PortfolioHoldingHistory[] {
  type Part = { date: string; value: bigint | null; cost: bigint | null };
  const byCurrency = new Map<
    string,
    { currency: Currency; series: Part[][] }
  >();
  for (const { currency, snapshots } of accounts) {
    const parts = valueDays(snapshots, securities, currency).map(
      ({ date, snapshot }): Part => {
        const held = snapshot.positions.filter(entry =>
          isThis(entry.securityId),
        );
        const { total, unknownValues } = valueSnapshot(
          held,
          securities,
          currency,
        );
        let cost: bigint | null = 0n;
        for (const entry of held) {
          const part =
            entry.side === 'long' ? minorIn(currency, entry.costBasis) : null;
          cost = cost === null || part === null ? null : cost + part;
        }
        return {
          date,
          value: unknownValues > 0 ? null : minorIn(currency, total),
          cost,
        };
      },
    );
    if (
      !snapshots.some(({ positions }) =>
        positions.some(entry => isThis(entry.securityId)),
      )
    ) {
      continue;
    }
    const key = `${currency.code}:${currency.scale}`;
    const group = byCurrency.get(key) ?? { currency, series: [] };
    group.series.push(parts);
    byCurrency.set(key, group);
  }

  return [...byCurrency.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, { currency, series }]) => {
      const money = (minor: bigint | null) =>
        minor === null
          ? null
          : {
              code: currency.code,
              scale: currency.scale,
              minor: minor.toString(),
            };
      const dates = [
        ...new Set(series.flatMap(parts => parts.map(({ date }) => date))),
      ].sort();
      const next = series.map(() => 0);
      const points = dates.map(date => {
        let value: bigint | null = 0n;
        let cost: bigint | null = 0n;
        series.forEach((parts, index) => {
          if (parts[next[index]]?.date === date) next[index]++;
          // An account keeps what it held until its next read.
          const current = parts[next[index] - 1];
          if (!current) return;
          value =
            value === null || current.value === null
              ? null
              : value + current.value;
          cost =
            cost === null || current.cost === null ? null : cost + current.cost;
        });
        return { date, value, cost };
      });
      const isHeld = ({ value, cost }: (typeof points)[number]) =>
        value !== 0n || cost !== 0n;
      let last = points.length - 1;
      while (last >= 0 && !isHeld(points[last])) last--;
      return {
        currency: { code: currency.code, scale: currency.scale },
        points: points
          // The day it was all sold stays, at zero; nothing after it does.
          .slice(points.findIndex(isHeld), last + 2)
          .map(point => ({
            date: point.date,
            value: money(point.value),
            cost: money(point.cost),
          })),
      };
    });
}

/**
 * How many of a holding's closes its page lists and charts: more than a
 * year of trading days.
 */
export const HOLDING_CLOSES = 400;

/**
 * The closes kept for a holding's securities, the newest first, one per
 * trading day: a close dated again on a weekend or a holiday is that trading
 * day's. When two brokers' securities have one for the same day, the later
 * dated, then the first security's, is kept.
 */
export function holdingCloses(
  closes: DayChangeInputs['closes'],
  isThis: (securityId: string) => boolean,
  securities: ReadonlyMap<string, Security>,
): PortfolioClose[] {
  const byDay = new Map<string, { dated: string; close: PortfolioClose }>();
  for (const [securityId, kept] of closes) {
    if (!isThis(securityId)) continue;
    const security = securities.get(securityId);
    for (const { day: dated, price } of kept) {
      const day = isAlwaysOpen(security)
        ? dated
        : tradingDayOf(dated, price.code);
      const known = byDay.get(day);
      if (known && known.dated >= dated) continue;
      byDay.set(day, { dated, close: { day, price } });
    }
  }
  return [...byDay.values()]
    .map(({ close }) => close)
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))
    .slice(0, HOLDING_CLOSES);
}
