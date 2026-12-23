// New York's market clock, for how long a quote is fresh and which day's
// close should exist by now. Pure.
import {
  addDays,
  previousTradingDay,
  tradingDayOf,
} from '#financial/portfolio/trading-days';

import type { MarketHistoryRange } from './models';

const NEW_YORK = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function newYork(time: number) {
  const parts = Object.fromEntries(
    NEW_YORK.formatToParts(new Date(time)).map(({ type, value }) => [
      type,
      value,
    ]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    clock: `${parts.hour}:${parts.minute}`,
  };
}

/** New York's calendar day at `time`. */
export function newYorkDay(time: number): string {
  return newYork(time).date;
}

/** The time `clock` (`HH:MM`) strikes in New York on `day`, in ms. */
export function newYorkTime(day: string, clock: string): number {
  const [year, month, date] = day.split('-').map(Number);
  const [hour, minute] = clock.split(':').map(Number);
  // Five hours behind UTC in winter, four in summer.
  const winter = Date.UTC(year, month - 1, date, hour + 5, minute);
  return newYork(winter).clock === clock ? winter : winter - 60 * 60_000;
}

/** Whether US markets are open at `time`: 9:30 to 16:00 on a trading day. */
export function isMarketOpen(time: number): boolean {
  const { date, clock } = newYork(time);
  return (
    tradingDayOf(date, 'USD') === date && clock >= '09:30' && clock < '16:00'
  );
}

// Tiingo publishes the day's end-of-day prices in the evening; by 18:00 they
// are there.
const CLOSES_PUBLISHED_AT = '18:00';

/** The latest trading day whose close a provider should have at `time`. */
export function latestClosedDay(time: number): string {
  const { date, clock } = newYork(time);
  return tradingDayOf(date, 'USD') === date && clock >= CLOSES_PUBLISHED_AT
    ? date
    : previousTradingDay(date, 'USD');
}

/** How long a quote stays fresh: two minutes while trading, an hour else. */
export function quoteFreshForMs(time: number): number {
  return isMarketOpen(time) ? 2 * 60_000 : 60 * 60_000;
}

const MONTHS_BACK: Record<
  Exclude<MarketHistoryRange, 'ytd' | 'max'>,
  number
> = { '1m': 1, '3m': 3, '6m': 6, '1y': 12, '5y': 60 };

/** The first day a range covers, ending on `last`; null for all of it. */
export function rangeStart(
  range: MarketHistoryRange,
  last: string,
): string | null {
  const [year, month, day] = last.split('-').map(Number);
  if (range === 'max') return null;
  if (range === 'ytd') return `${year}-01-01`;
  const start = new Date(Date.UTC(year, month - 1 - MONTHS_BACK[range], day));
  return addDays(start.toISOString().slice(0, 10), 1);
}
