// Reading a stored daily history (W5.8): weekly and monthly bars, the days
// that are missing, and figures worked out from the stored closes. Pure: no
// storage, no provider. Prices stay exact; only the percents are numbers.
import type { MarketHistorySummary } from '@actual-app/core/types/models';

import type { Price } from '#financial/portfolio/models';
import {
  addDays,
  dayAfter,
  tradingDayOf,
} from '#financial/portfolio/trading-days';

import type { MarketBar, MarketInterval } from './models';

/** Missing days listed in an answer; the count has them all. */
export const MAX_MISSING_LISTED = 100;

/**
 * Days the New York Stock Exchange closed outside its standing holidays
 * (trading-days.ts knows those), so they are not counted as missing.
 */
const ONE_OFF_CLOSINGS = new Set([
  '1994-04-27', // President Nixon's funeral
  '2001-09-11',
  '2001-09-12',
  '2001-09-13',
  '2001-09-14',
  '2004-06-11', // President Reagan's funeral
  '2007-01-02', // President Ford's funeral
  '2012-10-29', // Hurricane Sandy
  '2012-10-30',
  '2018-12-05', // President George H. W. Bush's funeral
  '2025-01-09', // President Carter's funeral
]);

function isTradingDay(day: string) {
  return tradingDayOf(day, 'USD') === day && !ONE_OFF_CLOSINGS.has(day);
}

/** Which week (its Monday) or month a day belongs to. */
function periodOf(day: string, interval: MarketInterval): string {
  if (interval === 'monthly') return day.slice(0, 7);
  if (interval === 'daily') return day;
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

function compare(a: Price, b: Price): number {
  const scale = Math.max(a.scale, b.scale);
  const left = BigInt(a.units) * 10n ** BigInt(scale - a.scale);
  const right = BigInt(b.units) * 10n ** BigInt(scale - b.scale);
  return left < right ? -1 : left > right ? 1 : 0;
}

function pick(
  prices: (Price | null)[],
  better: (order: number) => boolean,
): Price | null {
  let found: Price | null = null;
  for (const price of prices) {
    if (price && (found === null || better(compare(price, found)))) {
      found = price;
    }
  }
  return found;
}

/**
 * Daily bars as weekly or monthly ones: the first open, the highest high,
 * the lowest low, the last closes and the volume added up, dated the last
 * trading day stored in the period. Bars come oldest first.
 */
export function resample(
  bars: MarketBar[],
  interval: MarketInterval,
): MarketBar[] {
  if (interval === 'daily') return bars;
  const periods = new Map<string, MarketBar[]>();
  for (const bar of bars) {
    const key = periodOf(bar.day, interval);
    periods.set(key, [...(periods.get(key) ?? []), bar]);
  }
  return [...periods.values()].map(days => {
    const last = days[days.length - 1];
    const volumes = days.flatMap(day =>
      day.volume === null ? [] : [day.volume],
    );
    return {
      day: last.day,
      open: days[0].open,
      high: pick(
        days.map(day => day.high),
        order => order > 0,
      ),
      low: pick(
        days.map(day => day.low),
        order => order < 0,
      ),
      close: last.close,
      adjClose: last.adjClose,
      volume:
        volumes.length === 0 ? null : volumes.reduce((sum, v) => sum + v, 0),
    };
  });
}

/**
 * The trading days from `from` to `to` that have no bar, oldest first. Only
 * the US calendar is known, with its standing holidays and the one-off
 * closings above.
 */
export function missingTradingDays(
  bars: MarketBar[],
  from: string,
  to: string,
): string[] {
  const stored = new Set(bars.map(bar => bar.day));
  const missing: string[] = [];
  for (let day = from; day <= to; day = dayAfter(day)) {
    if (isTradingDay(day) && !stored.has(day)) missing.push(day);
  }
  return missing;
}

function toNumber(price: Price): number {
  return Number(price.units) / 10 ** price.scale;
}

/** A change as a percent, to two places. */
function percent(ratio: number): number {
  return Math.round((ratio - 1) * 10_000) / 100 || 0;
}

const YEAR_MS = 365.25 * 86_400_000;

/**
 * Figures of daily bars (oldest first) from themselves alone: the returns
 * from the first close to the last, the largest fall of the adjusted close
 * from an earlier high, and the highest and lowest close. Null without bars.
 */
export function summarize(bars: MarketBar[]): MarketHistorySummary | null {
  if (bars.length === 0) return null;
  const first = bars[0];
  const last = bars[bars.length - 1];
  const total = toNumber(last.adjClose) / toNumber(first.adjClose);
  const years =
    (Date.parse(`${last.day}T00:00:00Z`) -
      Date.parse(`${first.day}T00:00:00Z`)) /
    YEAR_MS;

  let peak = first;
  let drawdown: MarketHistorySummary['maxDrawdown'] = null;
  let worst = 1;
  let highest = first;
  let lowest = first;
  for (const bar of bars) {
    if (compare(bar.adjClose, peak.adjClose) > 0) peak = bar;
    const fall = toNumber(bar.adjClose) / toNumber(peak.adjClose);
    if (fall < worst) {
      worst = fall;
      drawdown = { pct: percent(fall), peak: peak.day, trough: bar.day };
    }
    if (compare(bar.close, highest.close) > 0) highest = bar;
    if (compare(bar.close, lowest.close) < 0) lowest = bar;
  }

  const close = (bar: MarketBar) => ({
    day: bar.day,
    close: bar.close,
    adjClose: bar.adjClose,
  });
  return {
    first: close(first),
    last: close(last),
    days: bars.length,
    priceReturnPct: percent(toNumber(last.close) / toNumber(first.close)),
    totalReturnPct: percent(total),
    annualizedReturnPct: years >= 1 ? percent(total ** (1 / years)) : null,
    maxDrawdown: drawdown,
    highestClose: { day: highest.day, close: highest.close },
    lowestClose: { day: lowest.day, close: lowest.close },
  };
}
