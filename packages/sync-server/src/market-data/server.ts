// The server's one market-data runtime, over its account database, for the
// router and the nightly job alike, so they share limits and requests in
// flight.
import { getAccountDb } from '#account-db';
import { readEncryptionKey } from '#plaid/user-ownership-migration';
import { createProfileSecrets } from '#profiles/secrets';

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

/** Null without the server key, which keeps provider keys sealed. */
export function getMarketDataRuntime(): MarketDataRuntime | null {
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
