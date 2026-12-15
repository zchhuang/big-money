import type {
  PortfolioHoldingHistory,
  PortfolioLot,
} from '@actual-app/core/types/models';

import type { Currency, Money } from '#financial/models';

import type { HoldingSnapshot, Position, Security } from './models';
import { holdingValue, valueDays, valueSnapshot } from './valuation';

// One security at every account that holds it (W5.1): its tax lots, and what
// the shares held were worth and cost on each day. Pure.

function minorIn(currency: Currency, value: Money | null): bigint | null {
  return value && value.code === currency.code && value.scale === currency.scale
    ? BigInt(value.minor)
    : null;
}

/**
 * A position's lots, the oldest first, each at the position's price. A source that sends none
 * gives one line for the whole position, with no purchase date.
 */
export function positionLots(
  position: Position,
  accountId: string,
  currency: Currency,
): PortfolioLot[] {
  const { side, price, taxLots } = position;
  const isReported = taxLots.length > 0;
  const lots = isReported
    ? taxLots
    : [
        {
          quantity: position.quantity,
          costBasis: position.costBasis,
          purchasedOn: null,
        },
      ];
  const money = (minor: bigint | null) =>
    minor === null
      ? null
      : {
          code: currency.code,
          scale: currency.scale,
          minor: minor.toString(),
        };
  // Stored lots have no order of their own: the oldest first, undated last.
  const ordered = [...lots].sort((a, b) =>
    (a.purchasedOn ?? '9999').localeCompare(b.purchasedOn ?? '9999'),
  );
  return ordered.map(({ quantity, costBasis, purchasedOn }) => {
    const value = price && holdingValue(quantity, price, side, currency);
    const cost = minorIn(currency, costBasis);
    return {
      accountId,
      side,
      isReported,
      purchasedOn,
      quantity,
      cost: money(cost),
      value,
      // As a position's: a short's basis sign is not settled (W5.3).
      unrealizedGain: money(
        value && cost !== null && side === 'long'
          ? BigInt(value.minor) - cost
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
