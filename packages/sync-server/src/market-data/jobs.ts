import type { Security } from '#financial/portfolio/models';
// The nightly refresh (`market-data.refresh`): appends the newest daily bars
// of every ticker with stored history and of the profile's own holdings,
// with that profile's key. One schedule per profile with a Tiingo key.
import { PermanentJobError, RetryableJobError } from '#jobs/index';
import type { JobDefinition, Jobs } from '#jobs/index';
import { log } from '#logging/logger';

import type { MarketAssetType } from './models';
import { isMarketDataFailure, parseSymbol } from './models';
import type { MarketDataService, RefreshResult } from './service';

export const REFRESH_JOB = 'market-data.refresh';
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
  /** What the profile holds; empty without financial records. */
  held: (profileId: string) => HeldInstrument[];
  /** Tickers with stored history, and the type stored for a ticker. */
  storedSymbols: () => string[];
  storedType: (symbol: string) => MarketAssetType | null;
  now?: () => number;
};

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
      // A held ticker stored as another kind of security is someone else's
      // listing under the same letters: matched by ticker and type (L034).
      const held = deps
        .held(owner.id)
        .filter(item => {
          const stored = deps.storedType(item.symbol);
          return stored === null || stored === item.assetType;
        })
        .map(item => item.symbol);
      const symbols = [...new Set([...deps.storedSymbols(), ...held])].sort();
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

function logRefresh(
  symbols: number,
  outcomes: Record<RefreshResult | 'failed', number>,
  ms: number,
) {
  log.info('market.refresh', { symbols, ...outcomes, ms });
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
  for (const profileId of wanted) scheduleMarketDataRefresh(jobs, profileId);
}
