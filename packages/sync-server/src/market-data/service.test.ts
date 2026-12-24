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
    const first = await service.history({ symbol: 'FIXA', range: 'max' });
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
    const again = await setUp().history({ symbol: 'FIXA', range: '1m' });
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
    await service.history({ symbol: 'FIXA', range: 'max' });
    tiingo.addBars('FIXA', [fixtureBar('2026-12-17', '103')]);
    time = THURSDAY_MIDDAY;
    // Thursday's close is not published at noon: nothing to ask.
    await service.history({ symbol: 'FIXA', range: 'max' });
    expect(tiingo.calls).toHaveLength(2);

    time = THURSDAY_EVENING;
    const history = await service.history({ symbol: 'FIXA', range: 'max' });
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
    await service.history({ symbol: 'FIXA', range: 'max' });
    tiingo.replaceBars('FIXA', [
      fixtureBar('2026-12-14', '50'),
      fixtureBar('2026-12-15', '50.75'),
      fixtureBar('2026-12-16', '51.125'),
      fixtureBar('2026-12-17', '51.5', true),
    ]);
    time = THURSDAY_EVENING;
    const history = await service.history({ symbol: 'FIXA', range: 'max' });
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
      service.history({ symbol: 'FIXA', range: 'max' }),
      service.history({ symbol: 'FIXA', range: '1m' }),
    ]);
    expect(a.bars).toHaveLength(3);
    expect(b.bars).toHaveLength(3);
    expect(tiingo.calls.filter(c => c.call === 'describe')).toHaveLength(1);
  });

  it('never asks Alpha Vantage for history', async () => {
    const service = setUp({ withTiingo: false, withAlpha: true });
    await expect(
      service.history({ symbol: 'FIXA', range: 'max' }),
    ).rejects.toMatchObject({
      code: 'NO_KEY',
    });
    expect(alpha.calls).toEqual([]);
  });

  it('on a 429 waits as long as Tiingo said, serving what is stored as stale', async () => {
    const service = setUp();
    await service.history({ symbol: 'FIXA', range: 'max' });
    time = THURSDAY_EVENING;
    tiingo.failWith(
      new MarketDataFailure('RATE_LIMITED', { retryAfterMs: 30 * 60_000 }),
    );
    const stale = await service.history({ symbol: 'FIXA', range: 'max' });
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
    await service.history({ symbol: 'FIXA', range: 'max' });
    expect(tiingo.calls.length).toBe(asked + 1);
  });

  it('refuses a ticker it has never stored while Tiingo is rate limited', async () => {
    const service = setUp();
    tiingo.failWith(
      new MarketDataFailure('RATE_LIMITED', { retryAfterMs: 1000 }),
    );
    await expect(
      service.history({ symbol: 'FIXA', range: 'max' }),
    ).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterMs: 1000,
    });
  });
});

describe('market-data history queries', () => {
  beforeEach(() => {
    tiingo.addHistory('FIXQ', [
      fixtureBar('2026-11-30', '100'),
      fixtureBar('2026-12-01', '110'),
      fixtureBar('2026-12-02', '99'),
      fixtureBar('2026-12-04', '105'),
      fixtureBar('2026-12-07', '120'),
      fixtureBar('2026-12-08', '90'),
    ]);
  });

  it('reads days asked for as weeks, with the missing ones and the figures', async () => {
    const service = setUp();
    const weekly = await service.history({
      symbol: 'FIXQ',
      from: '2026-12-01',
      to: '2026-12-07',
      interval: 'weekly',
    });
    expect(weekly).toMatchObject({
      range: null,
      from: '2026-12-01',
      to: '2026-12-07',
      interval: 'weekly',
      through: '2026-12-08',
      historyStart: '2026-11-30',
      storedOnly: false,
      missingDays: ['2026-12-03'],
      missingDayCount: 1,
    });
    expect(weekly.bars.map(({ day, close }) => [day, close])).toEqual([
      ['2026-12-04', usd('105')],
      ['2026-12-07', usd('120')],
    ]);
    // 120 / 110 - 1 = 9.0909…%; the largest fall is 110 to 99.
    expect(weekly.summary).toMatchObject({
      days: 4,
      totalReturnPct: 9.09,
      maxDrawdown: { pct: -10, peak: '2026-12-01', trough: '2026-12-02' },
    });
  });

  it('reads only what is stored when told not to refresh, asking no provider', async () => {
    const service = setUp();
    await expect(
      service.history({ symbol: 'FIXQ', refresh: false }),
    ).rejects.toMatchObject({ code: 'NOT_STORED' });
    expect(tiingo.calls).toEqual([]);

    await service.history({ symbol: 'FIXQ', range: 'max' });
    const asked = tiingo.calls.length;
    // A day later a refresh would ask for the new days; a stored read not.
    time = THURSDAY_EVENING;
    const stored = await service.history({
      symbol: 'FIXQ',
      range: 'max',
      interval: 'monthly',
      refresh: false,
    });
    expect(tiingo.calls).toHaveLength(asked);
    expect(stored).toMatchObject({
      storedOnly: true,
      stale: false,
      range: 'max',
      from: '2026-11-30',
      to: '2026-12-08',
    });
    expect(stored.bars.map(({ day }) => day)).toEqual([
      '2026-11-30',
      '2026-12-08',
    ]);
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
    await service.history({ symbol: 'FIXA', range: 'max' }); // describe + daily: both requests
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
    await service.history({ symbol: 'FIXA', range: 'max' });
    await expect(
      service.history({ symbol: 'FIXB', range: 'max' }),
    ).rejects.toMatchObject({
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
      previousClose: usd('101.5'),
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
      previousClose: usd('101.5'),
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

describe('market-data intraday', () => {
  // Wednesday 2026-12-16, 9:30 New York time is 14:30 UTC.
  const bars = ['100.5', '101', '100.75'].map((close, index) => ({
    time: new Date(
      Date.parse('2026-12-16T14:30:00Z') + index * 5 * 60_000,
    ).toISOString(),
    open: null,
    high: null,
    low: null,
    close: usd(close),
  }));

  it('asks once for five-minute bars, keeps them briefly, and measures from the stored close of the day before', async () => {
    const service = setUp();
    await service.history({ symbol: 'FIXA', range: 'max' });
    tiingo.setIntraday('FIXA', bars);
    time = THURSDAY_MIDDAY;
    const day = await service.intraday({ symbol: 'FIXA', range: '1d' });
    expect(day).toMatchObject({
      range: '1d',
      intervalMinutes: 5,
      previousClose: usd('101.5'),
      stale: false,
      sessions: [{ day: '2026-12-16' }],
    });
    expect(day.bars.map(bar => bar.close)).toEqual(bars.map(bar => bar.close));
    const week = await service.intraday({ symbol: 'FIXA', range: '5d' });
    expect(week.intervalMinutes).toBe(30);
    expect(tiingo.calls.filter(({ call }) => call === 'intraday')).toEqual([
      {
        call: 'intraday',
        symbol: 'FIXA',
        from: '2026-12-07',
        minutes: 5,
      },
    ]);
  });

  it('remembers a plan that refused intraday bars, and does not ask again', async () => {
    const service = setUp();
    tiingo.failWith(new MarketDataFailure('PLAN_REFUSED', { status: 403 }));
    for (let attempt = 0; attempt < 3; attempt++) {
      await expect(
        service.intraday({ symbol: 'FIXA', range: '1d' }),
      ).rejects.toMatchObject({ code: 'PLAN_REFUSED' });
    }
    expect(tiingo.calls.filter(({ call }) => call === 'intraday')).toHaveLength(
      1,
    );
  });

  it('sends the kept bars, marked stale, when the limit is reached', async () => {
    const service = setUp({
      limits: {
        tiingo: {
          buckets: [{ capacity: 1, perMs: 60 * 60_000 }],
          symbolsPerMonth: null,
        },
      },
    });
    tiingo.setIntraday('FIXA', bars);
    time = THURSDAY_MIDDAY;
    await service.intraday({ symbol: 'FIXA', range: '1d' });
    time += 10 * 60_000;
    const again = await service.intraday({ symbol: 'FIXA', range: '1d' });
    expect(again.stale).toBe(true);
    expect(again.bars).toHaveLength(3);
  });

  it('lets a portfolio take older bars of today, but not of a session before', async () => {
    const service = setUp();
    const asked = () =>
      tiingo.calls.filter(({ call }) => call === 'intraday').length;
    const read = (maxAgeMinutes?: number) =>
      service.intraday({ symbol: 'FIXA', range: '1d', maxAgeMinutes });
    time = THURSDAY_MIDDAY;
    // Only Wednesday's bars so far: the next may be today's first.
    tiingo.setIntraday('FIXA', bars);
    await read(40);
    time += 6 * 60_000;
    tiingo.setIntraday('FIXA', [
      ...bars,
      { ...bars[0], time: '2026-12-17T14:30:00.000Z' },
    ]);
    expect((await read(40)).sessions).toMatchObject([{ day: '2026-12-17' }]);
    expect(asked()).toBe(2);

    time += 30 * 60_000;
    await read(40);
    expect(asked()).toBe(2);
    // One ticker's own chart still asks for the newest.
    await read();
    expect(asked()).toBe(3);
    time += 41 * 60_000;
    await read(40);
    expect(asked()).toBe(4);
  });

  it('asks nothing for a mutual fund, which has no intraday prices', async () => {
    const service = setUp();
    tiingo.addInstrument({
      symbol: 'FIXF',
      name: 'Fixture Index Fund',
      assetType: 'mutual-fund',
      exchange: null,
      isActive: true,
    });
    await service.search('FIXF');
    await expect(
      service.intraday({ symbol: 'FIXF', range: '1d' }),
    ).rejects.toMatchObject({ code: 'NO_INTRADAY' });
    expect(tiingo.calls.some(({ call }) => call === 'intraday')).toBe(false);
  });
});
