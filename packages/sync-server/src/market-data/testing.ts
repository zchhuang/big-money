// For tests: an invented provider kept in memory, which records what it was
// asked and can be told to fail. No network, no key.
import { decimalToPrice } from '#financial/portfolio/numbers';

import type {
  MarketDataProvider,
  MarketInstrument,
  MarketIntradayBar,
  ProviderBar,
  ProviderId,
  ProviderInstrument,
  ProviderQuote,
} from './models';
import { MarketDataFailure } from './models';
import type { Fetch } from './providers/http';

export function usd(decimal: string) {
  return decimalToPrice(decimal, 'USD');
}

/** An invented day of prices; `close` doubles as every other price. */
export function fixtureBar(
  day: string,
  close: string,
  corporateAction = false,
): ProviderBar {
  const price = usd(close);
  return {
    day,
    open: price,
    high: price,
    low: price,
    close: price,
    adjClose: price,
    volume: 1000,
    corporateAction,
  };
}

export type FixtureCall =
  | { call: 'search'; query: string }
  | { call: 'quote'; symbols: string[] }
  | { call: 'describe'; symbol: string }
  | { call: 'daily'; symbol: string; from: string; to: string }
  | { call: 'intraday'; symbol: string; from: string; minutes: number };

export function createFixtureProvider(id: ProviderId = 'tiingo') {
  const calls: FixtureCall[] = [];
  const instruments: MarketInstrument[] = [];
  const described = new Map<string, ProviderInstrument>();
  const bars = new Map<string, ProviderBar[]>();
  const quotes = new Map<string, ProviderQuote>();
  const intraday = new Map<string, MarketIntradayBar[]>();
  let failure: MarketDataFailure | null = null;

  function failIfTold() {
    if (failure) throw failure;
  }

  const provider: MarketDataProvider = {
    id,
    async search(query) {
      calls.push({ call: 'search', query });
      failIfTold();
      return instruments.filter(instrument =>
        instrument.symbol.includes(query.toUpperCase()),
      );
    },
    async quote(symbols) {
      calls.push({ call: 'quote', symbols });
      failIfTold();
      return symbols.flatMap(symbol => quotes.get(symbol) ?? []);
    },
    async describe(symbol) {
      calls.push({ call: 'describe', symbol });
      failIfTold();
      const found = described.get(symbol);
      if (!found) throw new MarketDataFailure('NOT_FOUND');
      return found;
    },
    async dailyBars(symbol, from, to) {
      calls.push({ call: 'daily', symbol, from, to });
      failIfTold();
      return (bars.get(symbol) ?? []).filter(
        bar => bar.day >= from && bar.day <= to,
      );
    },
    async intradayBars(symbol, from, minutes) {
      calls.push({ call: 'intraday', symbol, from, minutes });
      failIfTold();
      return intraday.get(symbol) ?? [];
    },
  };

  return {
    provider,
    calls,
    addInstrument(instrument: MarketInstrument) {
      instruments.push(instrument);
    },
    /** A ticker with daily history, from its first bar to its last. */
    addHistory(symbol: string, days: ProviderBar[]) {
      bars.set(symbol, [...days]);
      described.set(symbol, {
        symbol,
        name: `${symbol} Fixture Fund`,
        exchange: 'NYSE',
        startDate: days[0]?.day ?? null,
        endDate: days.at(-1)?.day ?? null,
      });
    },
    addBars(symbol: string, days: ProviderBar[]) {
      bars.set(symbol, [...(bars.get(symbol) ?? []), ...days]);
    },
    replaceBars(symbol: string, days: ProviderBar[]) {
      bars.set(symbol, [...days]);
    },
    setIntraday(symbol: string, bars: MarketIntradayBar[]) {
      intraday.set(symbol, [...bars]);
    },
    setQuote(quote: ProviderQuote) {
      quotes.set(quote.symbol, quote);
    },
    failWith(next: MarketDataFailure | null) {
      failure = next;
    },
  };
}
export type FixtureProvider = ReturnType<typeof createFixtureProvider>;

// A fetch that answers from `answer` and records each address and header.
export type Seen = { url: URL; headers: Record<string, string> };

export function fakeFetch(answer: (url: URL) => Response) {
  const seen: Seen[] = [];
  const fetch: Fetch = async (input, init) => {
    const url = new URL(String(input));
    seen.push({ url, headers: Object.fromEntries(new Headers(init?.headers)) });
    return answer(url);
  };
  return { fetch, seen };
}

export function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}
