import type Database from 'better-sqlite3';

import type { Vault } from './models';
import { createFinancialRepository } from './repository';
import { createFinancialService } from './service';

// Composition entry point for an authenticated user's financial records.
// Budget-level calls (map, plan, acknowledge) take a budget the caller has
// already authorized. Repository: persistence. Service: business rules.
// Projection: pure conversion.
export function createFinancialStore(
  db: Database.Database,
  vault: Vault,
  userId: string,
) {
  if (typeof userId !== 'string' || !userId.trim() || userId.length > 500) {
    throw new Error('invalid-financial-identifier');
  }
  return createFinancialService(createFinancialRepository(db, vault, userId));
}
