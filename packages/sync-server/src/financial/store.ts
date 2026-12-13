import type Database from 'better-sqlite3';

import type { Vault } from './models';
import { createPortfolioRepository } from './portfolio/repository';
import { createRefundRepository } from './refunds/repository';
import { createFinancialRepository } from './repository';
import { createFinancialService } from './service';
import type { FinancialServiceOptions } from './service';
import { createTransferRepository } from './transfers/repository';

// Composition entry point for a financial profile's records. Build it only
// for a profile the caller is a member of (requireProfileMiddleware) or that
// owns the connection a job or webhook acts on. Budget-level calls (map,
// plan, acknowledge) take a budget of that profile, checked again here.
// Repository: persistence. Service: business rules. Projection: pure
// conversion.
export function createFinancialStore(
  db: Database.Database,
  vault: Vault,
  profileId: string,
  options: FinancialServiceOptions = {},
) {
  if (
    typeof profileId !== 'string' ||
    !profileId.trim() ||
    profileId.length > 500
  ) {
    throw new Error('invalid-financial-identifier');
  }
  return createFinancialService(
    createFinancialRepository(db, vault, profileId),
    createPortfolioRepository(db, vault, profileId),
    createTransferRepository(db, vault, profileId),
    createRefundRepository(db, vault, profileId),
    options,
  );
}
