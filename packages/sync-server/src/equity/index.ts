import type Database from 'better-sqlite3';

import type { Vault } from '#financial/models';

import { createEquityRepository } from './repository';
import type { EquityFinancial } from './service';
import { createEquityService } from './service';

export { createEquityRouter } from './router';
export type { OpenEquity } from './router';

// Composition entry point for one financial profile's equity entered by hand.
// Build it only for a profile the caller is a member of
// (requireProfileMiddleware), with that profile's financial store.
export function createEquity(
  db: Database.Database,
  vault: Vault,
  profileId: string,
  financial: EquityFinancial,
  options: Parameters<typeof createEquityService>[2] = {},
) {
  return createEquityService(
    createEquityRepository(db, vault, profileId),
    financial,
    options,
  );
}
