// A stand-in for Tiingo on development and e2e servers (`MARKET_DATA_FIXTURE`,
// server.ts): the demo investor's tickers with an invented daily history from
// 2019, which ends on the demo's last day with the very closes its broker
// reads. Nothing is ever sent anywhere. Each call gives the same prices.
import { demoCloses } from '#financial/portfolio/demo';
import { decimalToPrice } from '#financial/portfolio/numbers';

import type {
  MarketAssetType,
  MarketDataProvider,
  MarketInstrument,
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

type DemoTicker = {
  instrument: MarketInstrument;
  bars: ProviderBar[];
};

function buildTickers(): Map<string, DemoTicker> {
  const tickers = new Map<string, DemoTicker>();
  let seed = 29;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (const { ticker, name, type, growth, closes } of demoCloses()) {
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
    const last = all[all.length - 1].day;
    const paysOut = type !== 'equity';
    const bars = all.map(({ day, cents }): ProviderBar => {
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
  }
  return tickers;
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
  };
}
