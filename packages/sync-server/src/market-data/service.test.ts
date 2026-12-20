import Database from 'better-sqlite3';

import { createLimiter, DEFAULT_LIMITS } from './limits';
import type { ProviderLimits } from './limits';
import type { ProviderId } from './models';
import { MarketDataFailure } from './models';
import { createMarketDataRepository } from './repository';
import { addMarketDataTables } from './schema';
import { createMarketDataService } from './service';
import { createFixtureProvider, fixtureBar, usd } from './testing';
import type { FixtureProvider } from './testing';

// The service on real SQLite with invented providers. The clock starts on a
// Wednesday evening in New York, after that day's closes are published.
const WEDNESDAY_EVENING = Date.parse('2026-12-17T01:00:00Z'); // 20:00 ET
const THURSDAY_EVENING = Date.parse('2026-12-18T01:00:00Z');
const THURSDAY_MIDDAY = Date.parse('2026-12-17T17:00:00Z'); // 12:00 ET
const PROFILE = 'profile-fixture';

let db: Database.Database;
let time: number;
let tiingo: FixtureProvider;
let alpha: FixtureProvider;

function setUp(
  options: {
    limits?: Partial<Record<ProviderId, ProviderLimits>>;
    withTiingo?: boolean;
    withAlpha?: boolean;
  } = {},
) {
  const repository = createMarketDataRepository(db);
  const now = () => time;
  return createMarketDataService({
    profileId: PROFILE,
    repository,
    limiter: createLimiter({
      now,
      limits: { ...DEFAULT_LIMITS, ...options.limits },
      symbolsThisMonth: since => repository.symbolsRequestedSince(since),
    }),
    inFlight: new Map(),
    tiingo: options.withTiingo === false ? null : tiingo.provider,
    alphaVantage: options.withAlpha ? alpha.provider : null,
    now,
  });
}

beforeEach(() => {
  db = new Database(':memory:');
  addMarketDataTables(db);
  time = WEDNESDAY_EVENING;
  tiingo = createFixtureProvider('tiingo');
  alpha = createFixtureProvider('alphavantage');
  tiingo.addHistory('FIXA', [
    fixtureBar('2026-12-14', '100'),
    fixtureBar('2026-12-15', '101.5'),
    fixtureBar('2026-12-16', '102.25'),
  ]);
});
afterEach(() => db.close());

describe('market-data history', () => {
  it('backfills the whole history once, then answers from storage', async () => {
    const service = setUp();
    const first = await service.history('FIXA', 'max');
    expect(first.bars.map(bar => [bar.day, bar.close])).toEqual([
      ['2026-12-14', usd('100')],
      ['2026-12-15', usd('101.5')],
      ['2026-12-16', usd('102.25')],
    ]);
    expect(first).toMatchObject({
      through: '2026-12-16',
      stale: false,
      instrument: {
        symbol: 'FIXA',
        name: 'FIXA Fixture Fund',
        exchange: 'NYSE',
      },
    });
    expect(tiingo.calls).toEqual([
      { call: 'describe', symbol: 'FIXA' },
      { call: 'daily', symbol: 'FIXA', from: '2026-12-14', to: '2026-12-16' },
    ]);

    // A later read the same evening, by another service over the same
    // storage, asks nothing.
    const again = await setUp().history('FIXA', '1m');
    expect(again.bars).toHaveLength(3);
    expect(tiingo.calls).toHaveLength(2);
    // Stored exactly, as decimal text.
    expect(
      db
        .prepare("SELECT close FROM market_daily_bars WHERE day = '2026-12-15'")
        .get(),
    ).toEqual({ close: '101.5' });
  });

  it('asks only for the days after the last stored one', async () => {
    const service = setUp();
    await service.history('FIXA', 'max');
    tiingo.addBars('FIXA', [fixtureBar('2026-12-17', '103')]);
    time = THURSDAY_MIDDAY;
    // Thursday's close is not published at noon: nothing to ask.
    await service.history('FIXA', 'max');
    expect(tiingo.calls).toHaveLength(2);

    time = THURSDAY_EVENING;
    const history = await service.history('FIXA', 'max');
    expect(tiingo.calls.slice(2)).toEqual([
      { call: 'daily', symbol: 'FIXA', from: '2026-12-17', to: '2026-12-17' },
    ]);
    expect(history.bars.map(bar => bar.day)).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
    ]);
    expect(history.through).toBe('2026-12-17');
  });

  it('reads the whole history again after a split, whose adjusted closes all change', async () => {
    const service = setUp();
    await service.history('FIXA', 'max');
    tiingo.replaceBars('FIXA', [
      fixtureBar('2026-12-14', '50'),
      fixtureBar('2026-12-15', '50.75'),
      fixtureBar('2026-12-16', '51.125'),
      fixtureBar('2026-12-17', '51.5', true),
    ]);
    time = THURSDAY_EVENING;
    const history = await service.history('FIXA', 'max');
    expect(tiingo.calls.slice(2)).toEqual([
      { call: 'daily', symbol: 'FIXA', from: '2026-12-17', to: '2026-12-17' },
      { call: 'daily', symbol: 'FIXA', from: '2026-12-14', to: '2026-12-17' },
    ]);
    expect(history.bars.map(bar => bar.adjClose)).toEqual([
      usd('50'),
      usd('50.75'),
      usd('51.125'),
      usd('51.5'),
    ]);
  });

  it('asks the provider once for requests that arrive together', async () => {
    const service = setUp();
    const [a, b] = await Promise.all([
      service.history('FIXA', 'max'),
      service.history('FIXA', '1m'),
    ]);
    expect(a.bars).toHaveLength(3);
    expect(b.bars).toHaveLength(3);
    expect(tiingo.calls.filter(c => c.call === 'describe')).toHaveLength(1);
  });

  it('never asks Alpha Vantage for history', async () => {
    const service = setUp({ withTiingo: false, withAlpha: true });
    await expect(service.history('FIXA', 'max')).rejects.toMatchObject({
      code: 'NO_KEY',
    });
    expect(alpha.calls).toEqual([]);
  });

  it('on a 429 waits as long as Tiingo said, serving what is stored as stale', async () => {
    const service = setUp();
    await service.history('FIXA', 'max');
    time = THURSDAY_EVENING;
    tiingo.failWith(
      new MarketDataFailure('RATE_LIMITED', { retryAfterMs: 30 * 60_000 }),
    );
    const stale = await service.history('FIXA', 'max');
    expect(stale).toMatchObject({ stale: true, through: '2026-12-16' });
    expect(stale.bars).toHaveLength(3);
    const asked = tiingo.calls.length;

    // Within the wait nothing is sent, even with Tiingo answering again.
    tiingo.failWith(null);
    time += 10 * 60_000;
    await expect(service.quotes(['FIXA'])).resolves.toMatchObject({
      quotes: [{ symbol: 'FIXA', source: 'close', price: usd('102.25') }],
    });
    expect(tiingo.calls.length).toBe(asked);

    time += 30 * 60_000;
    await service.history('FIXA', 'max');
    expect(tiingo.calls.length).toBe(asked + 1);
  });

  it('refuses a ticker it has never stored while Tiingo is rate limited', async () => {
    const service = setUp();
    tiingo.failWith(
      new MarketDataFailure('RATE_LIMITED', { retryAfterMs: 1000 }),
    );
    await expect(service.history('FIXA', 'max')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterMs: 1000,
    });
  });
});

describe('market-data limits', () => {
  it('refuses before asking once the hourly allowance is spent', async () => {
    const service = setUp({
      limits: {
        tiingo: {
          buckets: [{ capacity: 2, perMs: 60 * 60_000 }],
          symbolsPerMonth: null,
        },
      },
    });
    await service.history('FIXA', 'max'); // describe + daily: both requests
    const refused = await service.search('FIX').catch((e: unknown) => e);
    expect(refused).toMatchObject({ code: 'LIMIT_REACHED', retryable: true });
    expect((refused as MarketDataFailure).retryAfterMs).toBe(30 * 60_000);
    expect(tiingo.calls.map(c => c.call)).toEqual(['describe', 'daily']);
  });

  it('refuses a new ticker past the monthly symbol count, but not one already counted', async () => {
    tiingo.addHistory('FIXB', [fixtureBar('2026-12-16', '10')]);
    const service = setUp({
      limits: {
        tiingo: { buckets: [], symbolsPerMonth: 1 },
      },
    });
    await service.history('FIXA', 'max');
    await expect(service.history('FIXB', 'max')).rejects.toMatchObject({
      code: 'LIMIT_REACHED',
    });
    expect(tiingo.calls.some(c => 'symbol' in c && c.symbol === 'FIXB')).toBe(
      false,
    );
    tiingo.setQuote({
      symbol: 'FIXA',
      price: usd('102.5'),
      previousClose: null,
      asOf: '2026-12-16T21:00:00.000Z',
    });
    await expect(service.quotes(['FIXA'])).resolves.toMatchObject({
      quotes: [{ symbol: 'FIXA', source: 'tiingo' }],
    });
  });
});

describe('market-data quotes and search', () => {
  it('falls back to Alpha Vantage when Tiingo fails, for search and quotes', async () => {
    alpha.addInstrument({
      symbol: 'FIXA',
      name: 'Fixture A',
      assetType: 'stock',
      exchange: null,
      isActive: true,
    });
    alpha.setQuote({
      symbol: 'FIXA',
      price: usd('99.5'),
      previousClose: null,
      asOf: '2026-12-16',
    });
    tiingo.failWith(new MarketDataFailure('UNAVAILABLE'));
    const service = setUp({ withAlpha: true });
    expect(await service.search('fix')).toEqual({
      instruments: [
        {
          symbol: 'FIXA',
          name: 'Fixture A',
          assetType: 'stock',
          exchange: null,
          isActive: true,
        },
      ],
      source: 'alphavantage',
    });
    expect(await service.quotes(['FIXA', 'NONE'])).toEqual({
      quotes: [
        {
          symbol: 'FIXA',
          price: usd('99.5'),
          previousClose: null,
          asOf: '2026-12-16',
          source: 'alphavantage',
        },
      ],
      missing: ['NONE'],
    });
    // The search said what FIXA is.
    expect(
      db
        .prepare(
          "SELECT asset_type FROM market_instruments WHERE symbol = 'FIXA'",
        )
        .get(),
    ).toEqual({ asset_type: 'stock' });
  });

  it('keeps a quote for two minutes while the market is open', async () => {
    time = THURSDAY_MIDDAY;
    tiingo.setQuote({
      symbol: 'FIXA',
      price: usd('101'),
      previousClose: usd('102.25'),
      asOf: '2026-12-17T17:00:00.000Z',
    });
    const service = setUp();
    await service.quotes(['FIXA']);
    time += 60_000;
    expect((await service.quotes(['FIXA'])).quotes[0].price).toEqual(
      usd('101'),
    );
    expect(tiingo.calls).toHaveLength(1);
    time += 2 * 60_000;
    tiingo.setQuote({
      symbol: 'FIXA',
      price: usd('101.75'),
      previousClose: usd('102.25'),
      asOf: '2026-12-17T17:03:00.000Z',
    });
    expect((await service.quotes(['FIXA'])).quotes[0].price).toEqual(
      usd('101.75'),
    );
    expect(tiingo.calls).toHaveLength(2);
  });

  it('needs a key for anything', async () => {
    const service = setUp({ withTiingo: false });
    await expect(service.search('fix')).rejects.toMatchObject({
      code: 'NO_KEY',
    });
    await expect(service.quotes(['FIXA'])).rejects.toMatchObject({
      code: 'NO_KEY',
    });
  });
});
