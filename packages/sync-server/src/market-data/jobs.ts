import type { Security } from '#financial/portfolio/models';
// The nightly refresh (`market-data.refresh`) appends the newest daily bars
// of every ticker with stored history, with that profile's key; one schedule
// per profile with a Tiingo key. The backfill (`market-data.backfill`) reads
// the whole history of each held security that has none yet, a few at a
// time, when a key is saved, at startup and each night.
import { PermanentJobError, RetryableJobError } from '#jobs/index';
import type { JobDefinition, Jobs } from '#jobs/index';
import { log } from '#logging/logger';

import type { MarketAssetType } from './models';
import { isMarketDataFailure, parseSymbol } from './models';
import type { MarketDataService, RefreshResult } from './service';

export const REFRESH_JOB = 'market-data.refresh';
export const BACKFILL_JOB = 'market-data.backfill';
const BACKFILL_KEY = 'held';
/**
 * Tickers one backfill run reads at most: two requests each, so a run takes
 * 40 of Tiingo's 50 an hour and leaves the person room to look things up.
 */
export const BACKFILL_PER_RUN = 20;
/** How long a backfill with more to read waits before its next run. */
export const BACKFILL_PAUSE_MS = 60 * 60_000;
const REFRESH_SCHEDULE = 'market-data.refresh';
const REFRESH_KEY = 'nightly';
// After midnight in New York, when the day's closes have long been published
// and Tiingo's daily allowance has just started again.
const REFRESH_CRON = '30 1 * * *';
const NEW_YORK = 'America/New_York';

/** Plaid's security types that a market-data ticker can be (L034). */
const HELD_TYPES: Record<string, MarketAssetType> = {
  equity: 'stock',
  etf: 'etf',
  'mutual fund': 'mutual-fund',
};

export type HeldInstrument = { symbol: string; assetType: MarketAssetType };

/**
 * The tickers of a profile's securities that can be looked up, with the type
 * the broker gave. Cash, options, bonds and crypto are left out. Pure.
 */
export function heldInstruments(securities: Security[]): HeldInstrument[] {
  const found = new Map<string, HeldInstrument>();
  for (const security of securities) {
    const symbol = parseSymbol(security.ticker);
    const assetType = HELD_TYPES[security.type.toLowerCase()];
    if (!symbol || !assetType || security.isCashEquivalent) continue;
    found.set(`${symbol}\n${assetType}`, { symbol, assetType });
  }
  return [...found.values()];
}

export type RefreshJobDeps = {
  /** The profile's market data, or null without a server key. */
  open: (profileId: string) => MarketDataService | null;
  /** Tickers with stored history. */
  storedSymbols: () => string[];
  /** Queues the profile's backfill of what it holds. */
  enqueueBackfill: (profileId: string) => void;
  now?: () => number;
};

export type BackfillJobDeps = {
  open: (profileId: string) => MarketDataService | null;
  /** What the profile holds; empty without financial records. */
  held: (profileId: string) => HeldInstrument[];
  /** What is stored of a ticker, or null for one never seen. */
  stored: (symbol: string) => {
    assetType: MarketAssetType | null;
    historyStart: string | null;
    requestedAt: number | null;
  } | null;
  now?: () => number;
};

/**
 * The held tickers with no stored history, matched by ticker and type (a
 * ticker stored as another kind of security is someone else's listing under
 * the same letters, L034), those never asked about first. Pure.
 */
export function tickersToBackfill(
  held: HeldInstrument[],
  stored: BackfillJobDeps['stored'],
): string[] {
  return held
    .flatMap(item => {
      const found = stored(item.symbol);
      if (found?.historyStart) return [];
      if (found?.assetType && found.assetType !== item.assetType) return [];
      return [{ symbol: item.symbol, asked: found?.requestedAt ?? -1 }];
    })
    .sort((a, b) => a.asked - b.asked || a.symbol.localeCompare(b.symbol))
    .map(item => item.symbol);
}

function parseEmpty(raw: unknown): Record<string, never> {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('invalid-market-data-payload');
  }
  return {};
}

export function marketDataRefreshJob(
  deps: RefreshJobDeps,
): JobDefinition<Record<string, never>> {
  const now = deps.now ?? Date.now;
  return {
    type: REFRESH_JOB,
    parsePayload: parseEmpty,
    timeoutMs: 10 * 60_000,
    maxAttempts: 5,
    async run({ owner, signal }) {
      if (owner.kind !== 'profile') {
        throw new PermanentJobError({
          code: 'OWNER_INVALID',
          action: 'configuration',
        });
      }
      const service = deps.open(owner.id);
      // No key (any more): nothing to refresh. Startup removes the schedule.
      if (!service?.hasHistoryProvider) return;
      const started = now();
      // New holdings are read in full by the backfill, a few at a time.
      deps.enqueueBackfill(owner.id);
      const symbols = deps.storedSymbols();
      const outcomes: Record<RefreshResult | 'failed', number> = {
        current: 0,
        updated: 0,
        backfilled: 0,
        failed: 0,
      };
      let unavailable = false;
      for (const symbol of symbols) {
        signal.throwIfAborted();
        try {
          outcomes[await service.refreshHistory(symbol, signal)]++;
        } catch (error) {
          if (!isMarketDataFailure(error)) throw error;
          if (error.code === 'ABORTED') throw error;
          if (error.code === 'KEY_REFUSED' || error.code === 'NO_KEY') {
            throw new PermanentJobError({
              code: 'MARKET_DATA_KEY_REFUSED',
              action: 'configuration',
            });
          }
          if (error.code === 'LIMIT_REACHED' || error.code === 'RATE_LIMITED') {
            // What was stored stays; the next attempt skips it.
            logRefresh(symbols.length, outcomes, now() - started);
            throw new RetryableJobError({
              code: 'MARKET_DATA_LIMIT',
              retryAfterMs: error.retryAfterMs ?? undefined,
            });
          }
          if (error.code === 'UNAVAILABLE') unavailable = true;
          outcomes.failed++;
        }
      }
      logRefresh(symbols.length, outcomes, now() - started);
      if (unavailable) {
        throw new RetryableJobError({ code: 'MARKET_DATA_UNAVAILABLE' });
      }
    },
  };
}

export function marketDataBackfillJob(
  deps: BackfillJobDeps,
): JobDefinition<Record<string, never>> {
  const now = deps.now ?? Date.now;
  return {
    type: BACKFILL_JOB,
    parsePayload: parseEmpty,
    timeoutMs: 10 * 60_000,
    // Each run past the first is a pause for the limits; a month of holdings
    // under Tiingo's 500 tickers fits in fewer.
    maxAttempts: 40,
    async run({ owner, signal }) {
      if (owner.kind !== 'profile') {
        throw new PermanentJobError({
          code: 'OWNER_INVALID',
          action: 'configuration',
        });
      }
      const service = deps.open(owner.id);
      if (!service?.hasHistoryProvider) return;
      const started = now();
      const wanted = tickersToBackfill(deps.held(owner.id), deps.stored);
      const batch = wanted.slice(0, BACKFILL_PER_RUN);
      const outcomes: Record<RefreshResult | 'failed', number> = {
        current: 0,
        updated: 0,
        backfilled: 0,
        failed: 0,
      };
      for (const symbol of batch) {
        signal.throwIfAborted();
        try {
          outcomes[await service.refreshHistory(symbol, signal)]++;
        } catch (error) {
          if (!isMarketDataFailure(error)) throw error;
          if (error.code === 'ABORTED') throw error;
          if (error.code === 'KEY_REFUSED' || error.code === 'NO_KEY') {
            throw new PermanentJobError({
              code: 'MARKET_DATA_KEY_REFUSED',
              action: 'configuration',
            });
          }
          if (error.code === 'LIMIT_REACHED' || error.code === 'RATE_LIMITED') {
            logRefresh(wanted.length, outcomes, now() - started, 'backfill');
            throw new RetryableJobError({
              code: 'MARKET_DATA_LIMIT',
              retryAfterMs: error.retryAfterMs ?? BACKFILL_PAUSE_MS,
            });
          }
          // Not found or unavailable: asked again after the others.
          outcomes.failed++;
        }
      }
      logRefresh(wanted.length, outcomes, now() - started, 'backfill');
      if (wanted.length > batch.length) {
        // More than one run's share: the rest after a pause, so the hour's
        // allowance is never spent on it alone.
        throw new RetryableJobError({
          code: 'MARKET_DATA_BACKFILL_CONTINUES',
          retryAfterMs: BACKFILL_PAUSE_MS,
        });
      }
    },
  };
}

/** Queues a profile's backfill; joins one already queued or running. */
export function enqueueMarketDataBackfill(jobs: Jobs, profileId: string) {
  jobs.enqueue(BACKFILL_JOB, {
    owner: { kind: 'profile', id: profileId },
    payload: {},
    key: BACKFILL_KEY,
  });
}

function logRefresh(
  symbols: number,
  outcomes: Record<RefreshResult | 'failed', number>,
  ms: number,
  kind: 'nightly' | 'backfill' = 'nightly',
) {
  log.info('market.refresh', { kind, symbols, ...outcomes, ms });
}

export function scheduleMarketDataRefresh(jobs: Jobs, profileId: string) {
  jobs.schedule({
    id: REFRESH_SCHEDULE,
    type: REFRESH_JOB,
    owner: { kind: 'profile', id: profileId },
    payload: {},
    key: REFRESH_KEY,
    cron: REFRESH_CRON,
    timezone: NEW_YORK,
  });
}

export function unscheduleMarketDataRefresh(jobs: Jobs, profileId: string) {
  jobs.unschedule(REFRESH_SCHEDULE, { kind: 'profile', id: profileId });
}

/**
 * A profile's Tiingo key was saved or removed: its nightly refresh starts or
 * stops, and a saved key starts the backfill of what the profile holds now.
 */
export function tiingoKeyChanged(
  jobs: Jobs,
  profileId: string,
  hasKey: boolean,
) {
  if (!hasKey) {
    unscheduleMarketDataRefresh(jobs, profileId);
    return;
  }
  scheduleMarketDataRefresh(jobs, profileId);
  enqueueMarketDataBackfill(jobs, profileId);
}

/**
 * At every start: a schedule for each profile with a Tiingo key, and none
 * for any other. Idempotent.
 */
export function reconcileMarketDataRefreshes(
  jobs: Jobs,
  profilesWithKey: string[],
) {
  const wanted = new Set(profilesWithKey);
  for (const { owner } of jobs.listSchedules(REFRESH_JOB)) {
    if (owner.kind === 'profile' && !wanted.has(owner.id)) {
      unscheduleMarketDataRefresh(jobs, owner.id);
    }
  }
  for (const profileId of wanted) {
    scheduleMarketDataRefresh(jobs, profileId);
    // Holdings with no history yet are read now, not at 01:30. A backfill
    // with nothing to read asks no provider.
    enqueueMarketDataBackfill(jobs, profileId);
  }
}
