import { MarketDataFailure } from '#market-data/models';
import { fakeFetch, json, usd } from '#market-data/testing';

import type { Fetch } from './http';
import { createTiingoProvider } from './tiingo';

// Invented responses in Tiingo's documented shape; no network, and a key
// that is not one.
const KEY = 'fixture-key-0001';

describe('the Tiingo provider', () => {
  it('reads search results, keeping only US stocks, ETFs and mutual funds', async () => {
    const { fetch, seen } = fakeFetch(() =>
      json([
        {
          ticker: 'fixa',
          name: 'Fixture A Corp',
          assetType: 'Stock',
          isActive: true,
        },
        {
          ticker: 'FIXF',
          name: 'Fixture Index Fund',
          assetType: 'Mutual Fund',
          isActive: false,
        },
        {
          ticker: 'FIXE',
          name: 'Fixture ETF',
          assetType: 'ETF',
          isActive: true,
        },
        { ticker: 'FIXX', name: 'Fixture Crypto', assetType: 'Crypto' },
        {
          ticker: 'FIXL',
          name: 'Fixture London',
          assetType: 'Stock',
          countryCode: 'GB',
        },
      ]),
    );
    const provider = createTiingoProvider({ apiKey: KEY, fetch });
    expect(await provider.search('fixture')).toEqual([
      {
        symbol: 'FIXA',
        name: 'Fixture A Corp',
        assetType: 'stock',
        exchange: null,
        isActive: true,
      },
      {
        symbol: 'FIXF',
        name: 'Fixture Index Fund',
        assetType: 'mutual-fund',
        exchange: null,
        isActive: false,
      },
      {
        symbol: 'FIXE',
        name: 'Fixture ETF',
        assetType: 'etf',
        exchange: null,
        isActive: true,
      },
    ]);
    expect(seen[0].url.href).toBe(
      'https://api.tiingo.com/tiingo/utilities/search?query=fixture',
    );
    // The key goes in the header, never in the address.
    expect(seen[0].headers.authorization).toBe(`Token ${KEY}`);
    expect(seen[0].url.href).not.toContain(KEY);
  });

  it('reads daily bars exactly, oldest first, and marks splits and dividends', async () => {
    const { fetch, seen } = fakeFetch(() =>
      json([
        {
          date: '2026-12-15T00:00:00.000Z',
          open: 100.1,
          high: 101.25,
          low: 99.5,
          close: 100.3,
          volume: 1200,
          adjClose: 98.123456789012,
          divCash: 0.42,
          splitFactor: 1,
        },
        {
          date: '2026-12-14T00:00:00.000Z',
          open: 100,
          high: 100,
          low: 100,
          close: 100,
          volume: 1000,
          adjClose: 97.8,
          divCash: 0,
          splitFactor: 1,
        },
        { date: '2026-12-16T00:00:00.000Z', close: null, adjClose: 1 },
      ]),
    );
    const provider = createTiingoProvider({ apiKey: KEY, fetch });
    const bars = await provider.dailyBars('FIXA', '2026-12-14', '2026-12-16');
    expect(bars.map(bar => [bar.day, bar.corporateAction])).toEqual([
      ['2026-12-14', false],
      ['2026-12-15', true],
    ]);
    expect(bars[1]).toMatchObject({
      close: usd('100.3'),
      high: usd('101.25'),
      adjClose: usd('98.123456789012'),
      volume: 1200,
    });
    expect(seen[0].url.pathname).toBe('/tiingo/daily/FIXA/prices');
    expect(Object.fromEntries(seen[0].url.searchParams)).toEqual({
      startDate: '2026-12-14',
      endDate: '2026-12-16',
      format: 'json',
    });
  });

  it('reads quotes of the symbols asked for, and what a ticker has', async () => {
    const { fetch, seen } = fakeFetch(url =>
      url.pathname === '/iex/'
        ? json([
            {
              ticker: 'FIXA',
              tngoLast: 101.5,
              last: null,
              prevClose: 100.3,
              timestamp: '2026-12-16T15:00:00-05:00',
            },
            {
              ticker: 'OTHER',
              tngoLast: 1,
              timestamp: '2026-12-16T15:00:00-05:00',
            },
          ])
        : json({
            ticker: 'fixa',
            name: 'Fixture A Corp',
            exchangeCode: 'NYSE',
            startDate: '1999-01-04',
            endDate: '2026-12-15',
          }),
    );
    const provider = createTiingoProvider({ apiKey: KEY, fetch });
    expect(await provider.quote(['FIXA', 'FIXB'])).toEqual([
      {
        symbol: 'FIXA',
        price: usd('101.5'),
        previousClose: usd('100.3'),
        asOf: '2026-12-16T20:00:00.000Z',
      },
    ]);
    expect(seen[0].url.searchParams.get('tickers')).toBe('FIXA,FIXB');
    expect(await provider.describe('FIXA')).toEqual({
      symbol: 'FIXA',
      name: 'Fixture A Corp',
      exchange: 'NYSE',
      startDate: '1999-01-04',
      endDate: '2026-12-15',
    });
  });

  it.each([
    [429, { 'Retry-After': '120' }, 'RATE_LIMITED', 120_000],
    [401, {}, 'KEY_REFUSED', null],
    [404, {}, 'NOT_FOUND', null],
    [503, {}, 'UNAVAILABLE', null],
  ] as const)(
    'turns status %i into %s, never keeping the message',
    async (status, headers, code, retryAfterMs) => {
      const { fetch } = fakeFetch(() =>
        json({ detail: `Error: fixture message ${KEY}` }, status, headers),
      );
      const provider = createTiingoProvider({ apiKey: KEY, fetch });
      const error = await provider.search('x').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(MarketDataFailure);
      expect(error).toMatchObject({ code, retryAfterMs });
      expect(String((error as Error).message)).not.toContain(KEY);
    },
  );

  it('says unavailable when the provider cannot be reached', async () => {
    const fetch: Fetch = async () => {
      throw new TypeError('fetch failed');
    };
    const provider = createTiingoProvider({ apiKey: KEY, fetch });
    await expect(provider.quote(['FIXA'])).rejects.toMatchObject({
      code: 'UNAVAILABLE',
      retryable: true,
    });
  });
});
