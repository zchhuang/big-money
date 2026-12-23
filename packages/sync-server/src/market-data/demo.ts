// A stand-in for Tiingo on development and e2e servers (`MARKET_DATA_FIXTURE`,
// server.ts): the demo investor's tickers with an invented daily history from
// 2019, which ends on the demo's last day with the very closes its broker
// reads, a few tickers the demo does not hold (for search), and five-minute
// bars of the last sessions of each stock and ETF. Nothing is ever sent
// anywhere. Each call gives the same prices.
import { demoCloses } from '#financial/portfolio/demo';
import { decimalToPrice } from '#financial/portfolio/numbers';

import { newYorkTime } from './clock';
import { SESSION_OPENS } from './intraday';
import type {
  MarketAssetType,
  MarketDataProvider,
  MarketInstrument,
  MarketIntradayBar,
  ProviderBar,
} from './models';
import { MarketDataFailure } from './models';

const HISTORY_START = '2019-01-02';
/** What a fund pays out in a year, which the adjusted close adds back. */
const FUND_YIELD = 0.018;
const ASSET_TYPES: Record<string, MarketAssetType> = {
  equity: 'stock',
  etf: 'etf',
  'mutual fund': 'mutual-fund',
};

function weekdaysBetween(from: string, before: string) {
  const days: string[] = [];
  const day = new Date(`${from}T00:00:00Z`);
  for (;;) {
    const date = day.toISOString().slice(0, 10);
    if (date >= before) return days;
    if (day.getUTCDay() % 6 !== 0) days.push(date);
    day.setUTCDate(day.getUTCDate() + 1);
  }
}

/**
 * Securities the demo investor does not hold, for search and the security
 * page: a name, a kind, the first close in cents and a year's growth.
 */
const NOT_HELD: Record<
  string,
  { name: string; type: string; cents: number; growth: number }
> = {
  LMNG: {
    name: 'Lumengrove Airlines',
    type: 'equity',
    cents: 2210,
    growth: 0.07,
  },
  HDVX: {
    name: 'Harbor Dividend Leaders ETF',
    type: 'etf',
    cents: 4120,
    growth: 0.09,
  },
  CGRX: {
    name: 'Calder Growth Fund',
    type: 'mutual fund',
    cents: 1875,
    growth: 0.11,
  },
};

/** Sessions of five-minute bars made for each stock and ETF. */
const INTRADAY_SESSIONS = 7;
const BARS_PER_SESSION = 78;

type DemoTicker = {
  instrument: MarketInstrument;
  bars: ProviderBar[];
};

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

function toBars(
  all: ReadonlyArray<{ day: string; cents: number }>,
  type: string,
): ProviderBar[] {
  const last = all[all.length - 1].day;
  const paysOut = type !== 'equity';
  return all.map(({ day, cents }): ProviderBar => {
    const close = decimalToPrice((cents / 100).toFixed(2), 'USD');
    const years = (Date.parse(last) - Date.parse(day)) / (365.25 * 86400000);
    const adjusted = paysOut
      ? decimalToPrice(
          ((cents / 100) * (1 + FUND_YIELD) ** -years).toFixed(4),
          'USD',
        )
      : close;
    return {
      day,
      open: close,
      high: close,
      low: close,
      close,
      adjClose: adjusted,
      volume: 100_000,
      corporateAction: false,
    };
  });
}

function buildTickers(): Map<string, DemoTicker> {
  const tickers = new Map<string, DemoTicker>();
  const add = (
    ticker: string,
    name: string,
    type: string,
    bars: ProviderBar[],
  ) =>
    tickers.set(ticker, {
      instrument: {
        symbol: ticker,
        name,
        assetType: ASSET_TYPES[type] ?? null,
        exchange: 'DEMO',
        isActive: true,
      },
      bars,
    });
  const random = seeded(29);
  const held = demoCloses();
  for (const { ticker, name, type, growth, closes } of held) {
    const first = closes[0];
    const earlier = weekdaysBetween(HISTORY_START, first.day);
    // Back from the first demo close, the way demo.ts makes its prices.
    const before: number[] = new Array(earlier.length);
    let price = first.cents;
    const calm = type === 'mutual fund' ? 0.4 : 1;
    for (let index = earlier.length - 1; index >= 0; index--) {
      price /= 1 + growth / 252 + (random() - 0.5) * 0.02 * calm;
      before[index] = Math.max(Math.round(price), 1);
    }
    const all = [
      ...earlier.map((day, index) => ({ day, cents: before[index] })),
      ...closes,
    ];
    add(ticker, name, type, toBars(all, type));
  }
  // Not held: forward from 2019 to the demo's last day, on their own seed so
  // the held tickers' prices stay as they were.
  const lastDay = held[0]?.closes.at(-1)?.day ?? HISTORY_START;
  const forward = seeded(41);
  for (const [ticker, { name, type, cents, growth }] of Object.entries(
    NOT_HELD,
  )) {
    let price = cents;
    const calm = type === 'mutual fund' ? 0.4 : 1;
    const all = weekdaysBetween(HISTORY_START, `${lastDay}~`).map(day => {
      price *= 1 + growth / 252 + (forward() - 0.5) * 0.02 * calm;
      return { day, cents: Math.max(Math.round(price), 1) };
    });
    add(ticker, name, type, toBars(all, type));
  }
  return tickers;
}

/**
 * Five-minute bars of a ticker's last sessions, from 9:30 New York time,
 * each session going from the close before to its own close by an invented
 * path, so the day's change matches the daily bars. None for a mutual fund,
 * which is priced once a day, as on IEX.
 */
function intradayOf(symbol: string, ticker: DemoTicker): MarketIntradayBar[] {
  if (ticker.instrument.assetType === 'mutual-fund') return [];
  const random = seeded(
    ([...symbol].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7) %
      2147483646) +
      1,
  );
  const days = ticker.bars.slice(-INTRADAY_SESSIONS - 1);
  return days.slice(1).flatMap((bar, index) => {
    const from =
      Number(days[index].close.units) / 10 ** days[index].close.scale;
    const to = Number(bar.close.units) / 10 ** bar.close.scale;
    const opens = newYorkTime(bar.day, SESSION_OPENS);
    let wander = 0;
    return Array.from({ length: BARS_PER_SESSION }, (_, step) => {
      const share = (step + 1) / BARS_PER_SESSION;
      wander += (random() - 0.5) * 0.004 * from;
      // The wander fades out by the close, which is the day's own.
      const value = from + (to - from) * share + wander * (1 - share);
      const close =
        step === BARS_PER_SESSION - 1
          ? bar.close
          : decimalToPrice(Math.max(value, 0.01).toFixed(2), 'USD');
      return {
        time: new Date(opens + step * 5 * 60_000).toISOString(),
        open: null,
        high: null,
        low: null,
        close,
      };
    });
  });
}

/** The demo's market data, as a provider. */
export function createDemoMarketProvider(): MarketDataProvider {
  const tickers = buildTickers();
  const find = (symbol: string) => {
    const found = tickers.get(symbol);
    if (!found) throw new MarketDataFailure('NOT_FOUND');
    return found;
  };
  return {
    id: 'tiingo',
    async search(query) {
      const wanted = query.toLowerCase();
      return [...tickers.values()]
        .map(({ instrument }) => instrument)
        .filter(
          ({ symbol, name }) =>
            symbol.toLowerCase().includes(wanted) ||
            (name ?? '').toLowerCase().includes(wanted),
        );
    },
    async quote(symbols) {
      return symbols.flatMap(symbol => {
        const bars = tickers.get(symbol)?.bars;
        const last = bars?.at(-1);
        if (!bars || !last) return [];
        return [
          {
            symbol,
            price: last.close,
            previousClose: bars.at(-2)?.close ?? null,
            asOf: last.day,
          },
        ];
      });
    },
    async describe(symbol) {
      const { instrument, bars } = find(symbol);
      return {
        symbol,
        name: instrument.name,
        exchange: instrument.exchange,
        startDate: bars[0]?.day ?? null,
        endDate: bars.at(-1)?.day ?? null,
      };
    },
    async dailyBars(symbol, from, to) {
      return find(symbol).bars.filter(bar => bar.day >= from && bar.day <= to);
    },
    // The demo's sessions end on its last day, whatever day it is now, so
    // `from` is not applied.
    async intradayBars(symbol) {
      return intradayOf(symbol, find(symbol));
    },
  };
}
