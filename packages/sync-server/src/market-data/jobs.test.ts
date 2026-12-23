import Database from 'better-sqlite3';

import type { Security } from '#financial/portfolio/models';
import { createJobs, PermanentJobError, RetryableJobError } from '#jobs/index';
import { applyJobsSchema } from '#jobs/schema';

import {
  BACKFILL_JOB,
  BACKFILL_PAUSE_MS,
  BACKFILL_PER_RUN,
  heldInstruments,
  marketDataBackfillJob,
  marketDataRefreshJob,
  reconcileMarketDataRefreshes,
  REFRESH_JOB,
  tiingoKeyChanged,
} from './jobs';
import { createLimiter, DEFAULT_LIMITS } from './limits';
import { MarketDataFailure } from './models';
import { createMarketDataRepository } from './repository';
import { addMarketDataTables } from './schema';
import { createMarketDataService } from './service';
import { createFixtureProvider, fixtureBar } from './testing';
import type { FixtureProvider } from './testing';

const WEDNESDAY_EVENING = Date.parse('2026-12-17T01:00:00Z');
const PROFILE = 'profile-fixture';

function security(
  id: string,
  ticker: string | null,
  type: string,
  isCashEquivalent = false,
): Security {
  return {
    id,
    name: `${id} fixture`,
    ticker,
    figi: null,
    type,
    subtype: null,
    isCashEquivalent,
    closePrice: null,
    closePriceAsOf: null,
  };
}

let db: Database.Database;
let tiingo: FixtureProvider;

beforeEach(() => {
  db = new Database(':memory:');
  addMarketDataTables(db);
  tiingo = createFixtureProvider();
  for (const symbol of ['HELD', 'KEPT', 'OTHR']) {
    tiingo.addHistory(symbol, [
      fixtureBar('2026-12-15', '10'),
      fixtureBar('2026-12-16', '11'),
    ]);
  }
});
afterEach(() => db.close());
beforeEach(() => {
  backfills = [];
});

function serviceFor(withKey = true, limiter = createLimiter({ now })) {
  return createMarketDataService({
    profileId: PROFILE,
    repository: createMarketDataRepository(db),
    limiter,
    inFlight: new Map(),
    tiingo: withKey ? tiingo.provider : null,
    alphaVantage: null,
    now,
  });
}
function now() {
  return WEDNESDAY_EVENING;
}

let backfills: string[] = [];

function job(withKey = true) {
  const service = serviceFor(withKey);
  return marketDataRefreshJob({
    open: () => service,
    storedSymbols: () => createMarketDataRepository(db).symbolsWithHistory(),
    enqueueBackfill: profileId => backfills.push(profileId),
    now,
  });
}

function backfill(
  held: Security[],
  service = serviceFor(),
): ReturnType<typeof marketDataBackfillJob> {
  const repository = createMarketDataRepository(db);
  return marketDataBackfillJob({
    open: () => service,
    held: () => heldInstruments(held),
    stored: symbol => repository.instrument(symbol),
    now,
  });
}

function run(definition: ReturnType<typeof job>) {
  return definition.run({
    jobId: 'job-fixture',
    payload: {},
    owner: { kind: 'profile', id: PROFILE },
    attempt: 1,
    signal: new AbortController().signal,
  });
}

function storedDays(symbol: string) {
  return db
    .prepare<[string], { day: string }>(
      'SELECT day FROM market_daily_bars WHERE symbol = ? ORDER BY day',
    )
    .all(symbol)
    .map(row => row.day);
}

describe('the market-data refresh job', () => {
  it('refreshes stored tickers and queues the backfill of new holdings', async () => {
    const repository = createMarketDataRepository(db);
    repository.saveBars('KEPT', [fixtureBar('2026-12-15', '10')], {
      historyStart: '2026-12-15',
      checkedAt: 0,
    });
    await run(job());
    expect(backfills).toEqual([PROFILE]);
    expect(storedDays('KEPT')).toEqual(['2026-12-15', '2026-12-16']);
    expect(storedDays('HELD')).toEqual([]);
    expect(tiingo.calls).toEqual([
      { call: 'daily', symbol: 'KEPT', from: '2026-12-16', to: '2026-12-16' },
    ]);
    // Run again: everything is current, so nothing is asked.
    await run(job());
    expect(tiingo.calls).toHaveLength(1);
  });

  it('stops for the limit and retries when it said, keeping what it stored', async () => {
    tiingo.failWith(
      new MarketDataFailure('RATE_LIMITED', { retryAfterMs: 90_000 }),
    );
    createMarketDataRepository(db).saveBars(
      'KEPT',
      [fixtureBar('2026-12-15', '10')],
      { historyStart: '2026-12-15', checkedAt: 0 },
    );
    const error = await run(job()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RetryableJobError);
    expect(error).toMatchObject({
      code: 'MARKET_DATA_LIMIT',
      retryAfterMs: 90_000,
    });
  });

  it('fails for good when the key is refused, and does nothing without one', async () => {
    tiingo.failWith(new MarketDataFailure('KEY_REFUSED'));
    await expect(
      run(backfill([security('s1', 'HELD', 'equity')])),
    ).rejects.toBeInstanceOf(PermanentJobError);

    tiingo.failWith(null);
    await run(backfill([security('s1', 'HELD', 'equity')], serviceFor(false)));
    await run(job(false));
    expect(storedDays('HELD')).toEqual([]);
    expect(backfills).toEqual([]);
  });

  it('keeps one nightly schedule per profile with a key', () => {
    const jobsDb = new Database(':memory:');
    try {
      applyJobsSchema(jobsDb);
      const jobs = createJobs({
        db: jobsDb,
        definitions: [job(), backfill([])],
      });
      reconcileMarketDataRefreshes(jobs, ['profile-a', 'profile-b']);
      reconcileMarketDataRefreshes(jobs, ['profile-b']);
      expect(jobs.listSchedules(REFRESH_JOB)).toEqual([
        expect.objectContaining({
          owner: { kind: 'profile', id: 'profile-b' },
          key: 'nightly',
        }),
      ]);
    } finally {
      jobsDb.close();
    }
  });
});

describe('the market-data backfill job', () => {
  it('reads the whole history of held securities matched by ticker and type', async () => {
    const repository = createMarketDataRepository(db);
    repository.saveBars('KEPT', [fixtureBar('2026-12-15', '10')], {
      historyStart: '2026-12-15',
      checkedAt: 0,
    });
    // OTHR is stored as an ETF, held as a stock: someone else's listing.
    repository.describeInstruments(
      [
        {
          symbol: 'OTHR',
          name: null,
          assetType: 'etf',
          exchange: null,
          isActive: true,
        },
      ],
      0,
    );
    await run(
      backfill([
        security('s1', 'held', 'equity'),
        security('s2', 'OTHR', 'equity'),
        security('s3', 'CASHX', 'mutual fund', true),
        security('s4', 'OPTX', 'derivative'),
        security('s5', null, 'equity'),
        security('s6', 'KEPT', 'etf'),
      ]),
    );
    expect(storedDays('HELD')).toEqual(['2026-12-15', '2026-12-16']);
    expect(storedDays('OTHR')).toEqual([]);
    // KEPT has history: the nightly refresh brings it up to date, not this.
    expect(storedDays('KEPT')).toEqual(['2026-12-15']);
    expect(tiingo.calls).toEqual([
      { call: 'describe', symbol: 'HELD' },
      { call: 'daily', symbol: 'HELD', from: '2026-12-15', to: '2026-12-16' },
    ]);
    // Again: nothing left to read, nothing asked.
    await run(backfill([security('s1', 'HELD', 'equity')]));
    expect(tiingo.calls).toHaveLength(2);
  });

  it('reads a share each run and leaves the rest of the hour to the person', async () => {
    const held = Array.from({ length: BACKFILL_PER_RUN + 5 }, (_, index) => {
      const symbol = `FX${String(index).padStart(2, '0')}`;
      tiingo.addHistory(symbol, [fixtureBar('2026-12-16', '10')]);
      return security(`s${index}`, symbol, 'etf');
    });
    // One limiter for both runs, as on the server: Tiingo's free tier.
    const limiter = createLimiter({ now, limits: DEFAULT_LIMITS });
    const service = serviceFor(true, limiter);

    const first = await run(backfill(held, service)).catch((e: unknown) => e);
    expect(first).toBeInstanceOf(RetryableJobError);
    expect(first).toMatchObject({
      code: 'MARKET_DATA_BACKFILL_CONTINUES',
      retryAfterMs: BACKFILL_PAUSE_MS,
    });
    const stored = createMarketDataRepository(db).symbolsWithHistory();
    expect(stored).toHaveLength(BACKFILL_PER_RUN);
    // Two requests a ticker: 40 of the hour's 50, so 10 remain to look up.
    expect(tiingo.calls).toHaveLength(2 * BACKFILL_PER_RUN);
    for (let i = 0; i < 10; i++) {
      limiter.take(PROFILE, 'tiingo', ['FX00']);
    }
    expect(() => limiter.take(PROFILE, 'tiingo', ['FX00'])).toThrow(
      'market-data-limit-reached',
    );

    // An hour later the allowance is back and the rest is read.
    const later = WEDNESDAY_EVENING + BACKFILL_PAUSE_MS;
    const nextService = createMarketDataService({
      profileId: PROFILE,
      repository: createMarketDataRepository(db),
      limiter: createLimiter({ now: () => later }),
      inFlight: new Map(),
      tiingo: tiingo.provider,
      alphaVantage: null,
      now: () => later,
    });
    await run(backfill(held, nextService));
    expect(createMarketDataRepository(db).symbolsWithHistory()).toHaveLength(
      BACKFILL_PER_RUN + 5,
    );
  });

  it('stops at the limit, keeps what it read and waits as long as the limit says', async () => {
    const limiter = createLimiter({
      now,
      limits: {
        ...DEFAULT_LIMITS,
        tiingo: {
          buckets: [{ capacity: 3, perMs: 60 * 60_000 }],
          symbolsPerMonth: 500,
        },
      },
    });
    const error = await run(
      backfill(
        [security('s1', 'HELD', 'equity'), security('s2', 'OTHR', 'equity')],
        serviceFor(true, limiter),
      ),
    ).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'MARKET_DATA_LIMIT' });
    expect((error as RetryableJobError).retryAfterMs).toBeGreaterThan(0);
    expect(storedDays('HELD')).toEqual(['2026-12-15', '2026-12-16']);
    expect(storedDays('OTHR')).toEqual([]);
  });

  it('is queued when a key is saved and at every start, once per profile', () => {
    const jobsDb = new Database(':memory:');
    try {
      applyJobsSchema(jobsDb);
      const jobs = createJobs({
        db: jobsDb,
        definitions: [job(), backfill([])],
      });
      const owner = { kind: 'profile', id: 'profile-a' } as const;
      tiingoKeyChanged(jobs, 'profile-a', true);
      reconcileMarketDataRefreshes(jobs, ['profile-a']);
      const queued = jobs.listJobs(owner, { type: BACKFILL_JOB });
      expect(queued).toEqual([
        expect.objectContaining({ state: 'queued', key: 'held' }),
      ]);
      expect(jobs.listSchedules(REFRESH_JOB)).toHaveLength(1);

      tiingoKeyChanged(jobs, 'profile-a', false);
      expect(jobs.listSchedules(REFRESH_JOB)).toEqual([]);
    } finally {
      jobsDb.close();
    }
  });
});
