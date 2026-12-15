import type { PortfolioDayChange } from '@actual-app/core/types/models';

import type { Currency } from '#financial/models';

import type { Activity, DailyClose, Position, Security } from './models';
import { holdingValue, previousWeekday } from './valuation';

// What a position gained or lost on its price's day (W5.1). Pure.

export type DayChangeInputs = {
  /** Each security's closes, oldest first. */
  closes: ReadonlyMap<string, readonly DailyClose[]>;
  /** The days each security's share count was changed by its issuer. */
  splits: ReadonlyMap<string, readonly string[]>;
};

const SPLITS = new Set(['split', 'stock distribution', 'spin off', 'merger']);

export function dayChangeInputs(
  closes: readonly DailyClose[],
  activity: readonly Activity[],
): DayChangeInputs {
  const byPrice = new Map<string, DailyClose[]>();
  for (const close of closes) {
    byPrice.set(close.securityId, [
      ...(byPrice.get(close.securityId) ?? []),
      close,
    ]);
  }
  const splits = new Map<string, string[]>();
  for (const { securityId, subtype, date } of activity) {
    if (securityId && subtype && SPLITS.has(subtype)) {
      splits.set(securityId, [...(splits.get(securityId) ?? []), date]);
    }
  }
  return { closes: byPrice, splits };
}

function dayBefore(date: string) {
  return new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);
}

/**
 * The position at its price less the same shares at the close before. Null
 * is unknown, never zero: no dated price, no close kept for the trading day
 * before (the first day, a day the server was off, or the day after a market
 * holiday, which is not known here), or a split in between, after which the
 * two prices are not for the same share.
 */
export function dayChange(
  position: Position,
  security: Security | undefined,
  currency: Currency,
  { closes, splits }: DayChangeInputs,
): PortfolioDayChange | null {
  const { price } = position;
  if (!price) return null;
  const kept = closes.get(position.securityId) ?? [];
  const latest = kept.at(-1);
  // A broker may send a price without its date. The same price as the latest
  // close is that close.
  const on =
    position.priceAsOf ??
    (latest &&
    latest.price.code === price.code &&
    latest.price.units === price.units &&
    latest.price.scale === price.scale
      ? latest.day
      : null);
  if (!on) return null;
  const before = kept.filter(({ day }) => day < on).at(-1);
  // Crypto trades every day; everything else on weekdays.
  const expected =
    security?.type === 'cryptocurrency' ? dayBefore(on) : previousWeekday(on);
  if (!before || before.day < expected) return null;
  const isSplit = splits
    .get(position.securityId)
    ?.some(date => date > before.day && date <= on);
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
    since: before.day,
    amount: {
      ...now,
      minor: (BigInt(now.minor) - BigInt(then.minor)).toString(),
    },
    previousValue: then,
  };
}
