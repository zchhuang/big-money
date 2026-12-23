// The server's one market-data runtime, over its account database, for the
// router and the nightly job alike, so they share limits and requests in
// flight.
import { getAccountDb } from '#account-db';
import { allowsFixtureData } from '#financial/router';
import { readEncryptionKey } from '#plaid/user-ownership-migration';
import { createProfileSecrets } from '#profiles/secrets';

import type { MarketDataProvider } from './models';

import { createMarketDataRuntime } from './index';
import type { MarketDataRuntime } from './index';

let runtime: MarketDataRuntime | null = null;

function serverKey(): Buffer | null {
  try {
    return readEncryptionKey();
  } catch {
    return null;
  }
}

// The demo is imported on first use, behind the gate, so a deployment never
// loads it.
function demoProvider(): MarketDataProvider {
  let made: Promise<MarketDataProvider> | null = null;
  const demo = () =>
    (made ??= import('./demo').then(module =>
      module.createDemoMarketProvider(),
    ));
  return {
    id: 'tiingo',
    search: async (...args) => (await demo()).search(...args),
    quote: async (...args) => (await demo()).quote(...args),
    describe: async (...args) => (await demo()).describe(...args),
    dailyBars: async (...args) => (await demo()).dailyBars(...args),
    intradayBars: async (...args) => (await demo()).intradayBars(...args),
  };
}

/**
 * `MARKET_DATA_FIXTURE=1` on a development or e2e server: the demo's invented
 * prices answer for Tiingo (demo.ts), so its charts can be drawn and checked
 * with no key and no network. A deployment never has it.
 */
function isFixture(env = process.env) {
  return allowsFixtureData(env) && env.MARKET_DATA_FIXTURE === '1';
}

/**
 * Null without the server key, which keeps provider keys sealed, unless the
 * fixture stands in for every provider.
 */
export function getMarketDataRuntime(): MarketDataRuntime | null {
  if (isFixture()) {
    runtime ??= createMarketDataRuntime({
      db: getAccountDb().db,
      secrets: () => {
        const current = serverKey();
        return current
          ? createProfileSecrets(getAccountDb().db, current)
          : null;
      },
      fixture: demoProvider(),
    });
    return runtime;
  }
  const key = serverKey();
  if (!key) return null;
  runtime ??= createMarketDataRuntime({
    db: getAccountDb().db,
    secrets: () => {
      const current = serverKey();
      return current ? createProfileSecrets(getAccountDb().db, current) : null;
    },
  });
  return runtime;
}
