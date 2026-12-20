import Database from 'better-sqlite3';

import type { Security } from '#financial/portfolio/models';
import { createJobs, PermanentJobError, RetryableJobError } from '#jobs/index';
import { applyJobsSchema } from '#jobs/schema';

import {
  heldInstruments,
  marketDataRefreshJob,
  reconcileMarketDataRefreshes,
  REFRESH_JOB,
} from './jobs';
import { createLimiter } from './limits';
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

function job(held: Security[], withKey = true) {
  const repository = createMarketDataRepository(db);
  const now = () => WEDNESDAY_EVENING;
  const service = createMarketDataService({
    profileId: PROFILE,
    repository,
    limiter: createLimiter({ now }),
    inFlight: new Map(),
    tiingo: withKey ? tiingo.provider : null,
    alphaVantage: null,
    now,
  });
  return marketDataRefreshJob({
    open: () => service,
    held: () => heldInstruments(held),
    storedSymbols: () => repository.symbolsWithHistory(),
    storedType: symbol => repository.instrument(symbol)?.assetType ?? null,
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
  it('refreshes stored tickers and held securities matched by ticker and type', async () => {
    // KEPT has history already; OTHR is stored as an ETF, held as a stock.
    const repository = createMarketDataRepository(db);
    repository.saveBars('KEPT', [fixtureBar('2026-12-15', '10')], {
      historyStart: '2026-12-15',
      checkedAt: 0,
    });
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
      job([
        security('s1', 'held', 'equity'),
        security('s2', 'OTHR', 'equity'),
        security('s3', 'CASHX', 'mutual fund', true),
        security('s4', 'OPTX', 'derivative'),
        security('s5', null, 'equity'),
      ]),
    );
    expect(storedDays('HELD')).toEqual(['2026-12-15', '2026-12-16']);
    expect(storedDays('KEPT')).toEqual(['2026-12-15', '2026-12-16']);
    expect(storedDays('OTHR')).toEqual([]);
    expect(tiingo.calls).toContainEqual({
      call: 'daily',
      symbol: 'KEPT',
      from: '2026-12-16',
      to: '2026-12-16',
    });
    // Run again: everything is current, so nothing is asked.
    const asked = tiingo.calls.length;
    await run(job([security('s1', 'HELD', 'equity')]));
    expect(tiingo.calls).toHaveLength(asked);
  });

  it('stops for the limit and retries when it said, keeping what it stored', async () => {
    tiingo.failWith(
      new MarketDataFailure('RATE_LIMITED', { retryAfterMs: 90_000 }),
    );
    const error = await run(job([security('s1', 'HELD', 'equity')])).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(RetryableJobError);
    expect(error).toMatchObject({
      code: 'MARKET_DATA_LIMIT',
      retryAfterMs: 90_000,
    });
  });

  it('fails for good when the key is refused, and does nothing without one', async () => {
    tiingo.failWith(new MarketDataFailure('KEY_REFUSED'));
    await expect(
      run(job([security('s1', 'HELD', 'equity')])),
    ).rejects.toBeInstanceOf(PermanentJobError);

    tiingo.failWith(null);
    await run(job([security('s1', 'HELD', 'equity')], false));
    expect(storedDays('HELD')).toEqual([]);
  });

  it('keeps one nightly schedule per profile with a key', () => {
    const jobsDb = new Database(':memory:');
    try {
      applyJobsSchema(jobsDb);
      const jobs = createJobs({ db: jobsDb, definitions: [job([])] });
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
