// The short ranges of a price (MARKET_DATA.md, Intraday): which regular
// sessions a range draws, its bars resampled, and the close it is measured
// from. Pure. Bars come from one request at five minutes over the last days,
// which serves both ranges.
import type {
  MarketIntraday,
  MarketIntradayBar,
  MarketIntradayRange,
  MarketSession,
} from '@actual-app/core/types/models';

import type { Price } from '#financial/portfolio/models';
import { previousTradingDay } from '#financial/portfolio/trading-days';

import { isMarketOpen, newYorkDay, newYorkTime } from './clock';

/** Minutes of each bar asked of the provider. */
export const FETCH_MINUTES = 5;
/**
 * Calendar days asked for: five sessions and the one before them, around a
 * weekend and a holiday. At five minutes that is about 550 bars, under the
 * 2,000 Tiingo's IEX feed gives back at most.
 */
export const DAYS_BACK = 10;

const RANGES: Record<
  MarketIntradayRange,
  { sessions: number; minutes: number }
> = {
  '1d': { sessions: 1, minutes: 5 },
  '5d': { sessions: 5, minutes: 30 },
};

export const SESSION_OPENS = '09:30';
export const SESSION_CLOSES = '16:00';

export function sessionOf(day: string): MarketSession {
  return {
    day,
    opensAt: new Date(newYorkTime(day, SESSION_OPENS)).toISOString(),
    closesAt: new Date(newYorkTime(day, SESSION_CLOSES)).toISOString(),
  };
}

/** The bars inside each regular session, by New York day, oldest first. */
function bySession(bars: readonly MarketIntradayBar[]) {
  const sessions = new Map<string, MarketIntradayBar[]>();
  for (const bar of bars) {
    const at = Date.parse(bar.time);
    const day = newYorkDay(at);
    const session = sessionOf(day);
    if (bar.time < session.opensAt || bar.time >= session.closesAt) continue;
    sessions.set(day, [...(sessions.get(day) ?? []), bar]);
  }
  return [...sessions.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
}

function extreme(a: Price | null, b: Price | null, isHigh: boolean) {
  if (!a) return b;
  if (!b) return a;
  const scale = Math.max(a.scale, b.scale);
  const units = (price: Price) =>
    BigInt(price.units) * 10n ** BigInt(scale - price.scale);
  return units(a) > units(b) === isHigh ? a : b;
}

/**
 * Bars of `minutes` each from finer ones of one session, each dated when its
 * stretch began, counted from the session's opening.
 */
export function resampleSession(
  bars: readonly MarketIntradayBar[],
  session: MarketSession,
  minutes: number,
): MarketIntradayBar[] {
  const opens = Date.parse(session.opensAt);
  const size = minutes * 60_000;
  const out: MarketIntradayBar[] = [];
  for (const bar of bars) {
    const slot =
      opens + Math.floor((Date.parse(bar.time) - opens) / size) * size;
    const time = new Date(slot).toISOString();
    const last = out.at(-1);
    if (last && last.time === time) {
      last.high = extreme(last.high, bar.high, true);
      last.low = extreme(last.low, bar.low, false);
      last.close = bar.close;
    } else {
      out.push({ ...bar, time });
    }
  }
  return out;
}

/**
 * The sessions a range draws, the latest last, with the close before them:
 * the stored daily close of the trading day before, else the last price of
 * the session before. The latest session is today's while trading, else the
 * last one with bars, so a closed market shows its last session.
 */
export function shapeIntraday(
  bars: readonly MarketIntradayBar[],
  range: MarketIntradayRange,
  now: number,
  storedClose: (day: string) => Price | null,
): Pick<
  MarketIntraday,
  'range' | 'intervalMinutes' | 'bars' | 'sessions' | 'previousClose' | 'isOpen'
> {
  const { sessions: count, minutes } = RANGES[range];
  const all = bySession(bars);
  const shown = all.slice(-count);
  const before = all.at(-count - 1);
  const first = shown[0]?.[0];
  const previousClose = first
    ? (storedClose(previousTradingDay(first, 'USD')) ??
      before?.[1].at(-1)?.close ??
      null)
    : null;
  const last = shown.at(-1)?.[0];
  return {
    range,
    intervalMinutes: minutes,
    bars: shown.flatMap(([day, sessionBars]) =>
      minutes === FETCH_MINUTES
        ? sessionBars
        : resampleSession(sessionBars, sessionOf(day), minutes),
    ),
    sessions: shown.map(([day]) => sessionOf(day)),
    previousClose,
    isOpen: last !== undefined && isMarketOpen(now) && last === newYorkDay(now),
  };
}
