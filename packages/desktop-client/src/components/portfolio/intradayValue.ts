import type {
  MarketAssetType,
  MarketIntraday,
  MarketSession,
  PortfolioPrice,
} from '@actual-app/core/types/models';

import type { PortfolioPosition } from './holdingRows';
import { changeFrom, marketAssetTypeOf } from './marketPrices';
import { roundHalfAwayFromZero } from './marketValue';
import type { PortfolioCurrency } from './usePortfolioMoney';
import type { ValuePoint } from './valueSplit';

// What the holdings are worth through the latest trading session (W5.8): the
// shares held now at each stock's and ETF's price during the day. Pure; every
// figure is exact.

export type DayTicker = { symbol: string; assetType: MarketAssetType };

/**
 * Tickers asked for at most, the largest holdings first. Each is one of the
 * 50 requests a Tiingo key has an hour.
 */
export const MAX_DAY_TICKERS = 25;

/**
 * How old each ticker's prices may be, in minutes, so that a portfolio left
 * open asks for about 30 an hour and leaves the rest of the key's allowance.
 */
export function dayMaxAgeMinutes(tickers: number): number {
  return Math.min(Math.max(tickers * 2, 5), 60);
}

/** The ticker of a position that has prices during the day, or null. */
function dayTickerOf(
  position: PortfolioPosition,
  code: string,
): DayTicker | null {
  const assetType = marketAssetTypeOf(position.type);
  if (
    position.isCash ||
    !position.ticker ||
    position.price?.code !== code ||
    (assetType !== 'stock' && assetType !== 'etf')
  ) {
    return null;
  }
  return { symbol: position.ticker.toUpperCase(), assetType };
}

/** The stocks and ETFs to ask prices during the day for, the largest first. */
export function dayTickers(
  positions: readonly PortfolioPosition[],
  code: string,
): DayTicker[] {
  const found = new Map<string, DayTicker & { size: bigint }>();
  for (const position of positions) {
    const ticker = dayTickerOf(position, code);
    if (!ticker) continue;
    const value = BigInt(position.value?.minor ?? 0);
    const size = value < 0n ? -value : value;
    const known = found.get(ticker.symbol);
    if (known) known.size += size;
    else found.set(ticker.symbol, { ...ticker, size });
  }
  return [...found.values()]
    .sort((a, b) =>
      a.size === b.size
        ? a.symbol.localeCompare(b.symbol)
        : a.size > b.size
          ? -1
          : 1,
    )
    .slice(0, MAX_DAY_TICKERS)
    .map(({ symbol, assetType }) => ({ symbol, assetType }));
}

export type DayLine = {
  /** Each dated by an ISO time. */
  points: ValuePoint[];
  /** Where each point sits, in slots from the session's opening. */
  positions: number[];
  /** Slots in the session. */
  slots: number;
  intervalMinutes: number;
  session: MarketSession;
  isOpen: boolean;
  /**
   * From the close before the session. Null when a price then is not known:
   * leaving it out would show a gain or a loss that never happened.
   */
  change: { amount: bigint; percent: number } | null;
  /** Holdings, cash aside, that stay at their last value all day. */
  still: number;
  /** Holdings with no value at all, which the line leaves out. */
  unknown: number;
  /** Some prices are older than asked for: the provider could not be asked. */
  isStale: boolean;
};

/**
 * The value through the latest session any ticker has: each stock and ETF at
 * its last price by then (the close before, until its first), and everything
 * else at the value it has now. Null when no ticker has prices.
 */
export function dayLine(
  positions: readonly PortfolioPosition[],
  intradays: readonly MarketIntraday[],
  currency: PortfolioCurrency,
): DayLine | null {
  const days = intradays.flatMap(({ sessions }) => sessions);
  if (days.length === 0) return null;
  const session = days.reduce((a, b) => (b.day > a.day ? b : a));
  const ofSession = intradays.filter(({ sessions }) =>
    sessions.some(({ day }) => day === session.day),
  );
  const size = ofSession[0].intervalMinutes * 60_000;
  const opens = Date.parse(session.opensAt);
  const slotOf = (time: string) =>
    Math.floor((Date.parse(time) - opens) / size);

  let base = 0n;
  const still = new Set<string>();
  const unknown = new Set<string>();
  const live: Array<{
    position: PortfolioPosition;
    prices: Map<number, PortfolioPrice>;
    first: PortfolioPrice;
    previousClose: PortfolioPrice | null;
  }> = [];
  for (const position of positions) {
    const ticker = dayTickerOf(position, currency.code);
    const intraday =
      ticker &&
      ofSession.find(
        ({ instrument }) =>
          instrument.symbol === ticker.symbol &&
          // Another kind under the same letters is another security (L034).
          (instrument.assetType === null ||
            instrument.assetType === ticker.assetType),
      );
    const bars = (intraday?.bars ?? []).filter(
      ({ close, time }) =>
        close.code === currency.code &&
        time >= session.opensAt &&
        time < session.closesAt,
    );
    if (intraday && bars.length > 0) {
      const { previousClose } = intraday;
      live.push({
        position,
        prices: new Map(bars.map(bar => [slotOf(bar.time), bar.close])),
        first: bars[0].close,
        previousClose:
          previousClose?.code === currency.code ? previousClose : null,
      });
    } else if (position.value?.code === currency.code) {
      base += BigInt(position.value.minor);
      if (!position.isCash) still.add(position.holdingId);
    } else {
      unknown.add(position.holdingId);
    }
  }
  if (live.length === 0) return null;

  const valueAt = (
    { quantity, side }: PortfolioPosition,
    price: PortfolioPrice,
  ) => {
    const value = roundHalfAwayFromZero(
      BigInt(quantity.units) * BigInt(price.units),
      quantity.scale + price.scale,
      currency.scale,
    );
    return side === 'short' ? -value : value;
  };
  const slotsWithPrices = [
    ...new Set(live.flatMap(({ prices }) => [...prices.keys()])),
  ].sort((a, b) => a - b);
  const latest = live.map(({ previousClose, first }) => previousClose ?? first);
  const points = slotsWithPrices.map((slot): ValuePoint => {
    let value = base;
    live.forEach(({ position, prices }, index) => {
      latest[index] = prices.get(slot) ?? latest[index];
      value += valueAt(position, latest[index]);
    });
    return {
      date: new Date(opens + slot * size).toISOString(),
      value,
      putIn: null,
    };
  });

  let before: bigint | null = base;
  for (const { position, previousClose } of live) {
    if (before === null || previousClose === null) before = null;
    else before += valueAt(position, previousClose);
  }
  const priceOf = (value: bigint): PortfolioPrice => ({
    ...currency,
    units: value.toString(),
  });
  const change =
    before === null
      ? null
      : changeFrom(priceOf(before), priceOf(points.at(-1)?.value ?? before));
  return {
    points,
    positions: slotsWithPrices,
    slots: Math.round((Date.parse(session.closesAt) - opens) / size),
    intervalMinutes: ofSession[0].intervalMinutes,
    session,
    isOpen: ofSession.some(({ isOpen }) => isOpen),
    change: change && {
      amount: BigInt(change.amount.units),
      percent: change.percent,
    },
    still: still.size,
    unknown: unknown.size,
    isStale: ofSession.some(({ stale }) => stale),
  };
}
