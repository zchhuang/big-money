import type {
  MarketDataSettings,
  MarketDataSettingsChange,
} from '@actual-app/core/types/models';
// Composition entry of public market data (W5.8): one runtime per server,
// holding the shared cache, the limits per key and the requests in flight,
// and a service per profile built from that profile's sealed keys.
import type Database from 'better-sqlite3';

import type { ProfileSecrets } from '#profiles/secrets';

import { createLimiter } from './limits';
import type { MarketDataProvider, ProviderId } from './models';
import { createAlphaVantageProvider } from './providers/alpha-vantage';
import type { Fetch } from './providers/http';
import { createTiingoProvider } from './providers/tiingo';
import { createMarketDataRepository } from './repository';
import { createIntradayMemory, createMarketDataService } from './service';
import type { InFlight } from './service';

export { createMarketDataRouter } from './router';
export {
  enqueueMarketDataBackfill,
  heldInstruments,
  marketDataBackfillJob,
  marketDataRefreshJob,
  reconcileMarketDataRefreshes,
  scheduleMarketDataRefresh,
  tiingoKeyChanged,
  unscheduleMarketDataRefresh,
} from './jobs';

/** Where a profile's provider keys are kept (profiles/secrets.ts). */
export const MARKET_DATA_SECRETS = {
  tiingo: 'tiingo_apiKey',
  alphavantage: 'alphavantage_apiKey',
} as const satisfies Record<ProviderId, string>;

export type MarketDataRuntimeOptions = {
  db: Database.Database;
  /** The profile secrets, or null without the server key. */
  secrets: () => ProfileSecrets | null;
  now?: () => number;
  fetch?: Fetch;
  /** Test addresses; production always uses the providers' own. */
  urls?: { tiingo?: string; alphavantage?: string };
  /**
   * Development and e2e servers only: answers for Tiingo for every profile,
   * with or without a key, and nothing is sent anywhere (server.ts).
   */
  fixture?: MarketDataProvider;
};

export function createMarketDataRuntime({
  db,
  secrets,
  now = Date.now,
  fetch,
  urls = {},
  fixture,
}: MarketDataRuntimeOptions) {
  const repository = createMarketDataRepository(db);
  const limiter = createLimiter({
    now,
    symbolsThisMonth: since => repository.symbolsRequestedSince(since),
  });
  const inFlight: InFlight = new Map();
  const intradayMemory = createIntradayMemory();

  function keyOf(profileId: string, provider: ProviderId) {
    return secrets()?.get(profileId, MARKET_DATA_SECRETS[provider]) ?? null;
  }

  function settings(profileId: string): MarketDataSettings {
    return {
      hasTiingoKey:
        fixture !== undefined || keyOf(profileId, 'tiingo') !== null,
      hasAlphaVantageKey: keyOf(profileId, 'alphavantage') !== null,
    };
  }

  return {
    repository,
    settings,

    /** Null when the server has no key to keep provider keys sealed. */
    open(profileId: string) {
      if (fixture) {
        return createMarketDataService({
          profileId,
          repository,
          limiter,
          inFlight,
          intradayMemory,
          now,
          tiingo: fixture,
          alphaVantage: null,
        });
      }
      if (!secrets()) return null;
      const tiingoKey = keyOf(profileId, 'tiingo');
      const alphaVantageKey = keyOf(profileId, 'alphavantage');
      return createMarketDataService({
        profileId,
        repository,
        limiter,
        inFlight,
        intradayMemory,
        now,
        tiingo: tiingoKey
          ? createTiingoProvider({
              apiKey: tiingoKey,
              fetch,
              baseUrl: urls.tiingo,
            })
          : null,
        alphaVantage: alphaVantageKey
          ? createAlphaVantageProvider({
              apiKey: alphaVantageKey,
              fetch,
              baseUrl: urls.alphavantage,
            })
          : null,
      });
    },

    /** Saves or removes keys, all of the change or none of it. */
    changeSettings(
      profileId: string,
      change: MarketDataSettingsChange,
    ): MarketDataSettings {
      const store = secrets();
      if (!store) throw new Error('profile-secrets-key-missing');
      const entries: [ProviderId, string | null | undefined][] = [
        ['tiingo', change.tiingoKey],
        ['alphavantage', change.alphaVantageKey],
      ];
      db.transaction(() => {
        for (const [provider, value] of entries) {
          if (value === undefined) continue;
          if (value === null) {
            store.reset(profileId, MARKET_DATA_SECRETS[provider]);
          } else {
            store.set(profileId, MARKET_DATA_SECRETS[provider], value);
          }
        }
      })();
      return settings(profileId);
    },
  };
}
export type MarketDataRuntime = ReturnType<typeof createMarketDataRuntime>;

/** Profiles with a Tiingo key: those the nightly refresh runs for. */
export function profilesWithTiingoKey(db: Database.Database): string[] {
  const table = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'profile_secrets'",
    )
    .get();
  if (!table) return [];
  return db
    .prepare<[string], { profile_id: string }>(
      'SELECT DISTINCT profile_id FROM profile_secrets WHERE name = ? ORDER BY profile_id',
    )
    .all(MARKET_DATA_SECRETS.tiingo)
    .map(row => row.profile_id);
}
