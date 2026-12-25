import type Database from 'better-sqlite3';

import type { Vault } from '#financial/models';

import { createWatchlistRepository } from './repository';
import { createWatchlistService } from './service';
import type { WatchlistServiceOptions } from './service';

export { createWatchlistsRouter } from './router';
export type { OpenWatchlists } from './router';

// Composition entry point for one financial profile's watchlists. Build it
// only for a profile the caller is a member of (requireProfileMiddleware).
export function createWatchlists(
  db: Database.Database,
  vault: Vault,
  profileId: string,
  options: WatchlistServiceOptions = {},
) {
  return createWatchlistService(
    createWatchlistRepository(db, vault, profileId),
    options,
  );
}
