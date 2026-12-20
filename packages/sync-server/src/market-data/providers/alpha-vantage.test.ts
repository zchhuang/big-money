import { fakeFetch, json, usd } from '#market-data/testing';

import { createAlphaVantageProvider } from './alpha-vantage';

// Invented responses in Alpha Vantage's documented shape; no network.
const KEY = 'fixture-key-0002';

describe('the Alpha Vantage provider', () => {
  it('searches and quotes one symbol a request, US listings only', async () => {
    const { fetch, seen } = fakeFetch(url =>
      url.searchParams.get('function') === 'SYMBOL_SEARCH'
        ? json({
            bestMatches: [
              {
                '1. symbol': 'FIXA',
                '2. name': 'Fixture A Corp',
                '3. type': 'Equity',
                '4. region': 'United States',
              },
              {
                '1. symbol': 'FIXA.LON',
                '2. name': 'Fixture A plc',
                '3. type': 'Equity',
                '4. region': 'United Kingdom',
              },
            ],
          })
        : url.searchParams.get('symbol') === 'FIXA'
          ? json({
              'Global Quote': {
                '01. symbol': 'FIXA',
                '05. price': '101.5000',
                '07. latest trading day': '2026-12-16',
                '08. previous close': '100.3000',
              },
            })
          : json({ 'Global Quote': {} }),
    );
    const provider = createAlphaVantageProvider({ apiKey: KEY, fetch });
    expect(await provider.search('fixture')).toEqual([
      {
        symbol: 'FIXA',
        name: 'Fixture A Corp',
        assetType: 'stock',
        exchange: null,
        isActive: true,
      },
    ]);
    expect(await provider.quote(['FIXA', 'FIXB'])).toEqual([
      {
        symbol: 'FIXA',
        price: usd('101.5'),
        previousClose: usd('100.3'),
        asOf: '2026-12-16',
      },
    ]);
    expect(seen.map(s => s.url.searchParams.get('function'))).toEqual([
      'SYMBOL_SEARCH',
      'GLOBAL_QUOTE',
      'GLOBAL_QUOTE',
    ]);
  });

  it('takes a note in place of data as "too many requests"', async () => {
    const { fetch } = fakeFetch(() =>
      json({ Information: 'fixture: the daily limit was reached' }),
    );
    const provider = createAlphaVantageProvider({ apiKey: KEY, fetch });
    await expect(provider.search('x')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryable: true,
    });
  });
});
