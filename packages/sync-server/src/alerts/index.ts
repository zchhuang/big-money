// Composition entry for alerts (W10, docs/big-money/ALERTS.md).
import type Database from 'better-sqlite3';

import type { Vault } from '#financial/models';

import { createAlertHousekeeping, createAlertRepository } from './repository';
import { createAlertService } from './service';

/**
 * One profile's alerts. Build it only for a profile the caller is a member
 * of (requireProfileMiddleware) or the owner of the job acting on it.
 */
export function createAlertStore(
  db: Database.Database,
  vault: Vault,
  profileId: string,
) {
  if (
    typeof profileId !== 'string' ||
    !profileId.trim() ||
    profileId.length > 500
  ) {
    throw new Error('invalid-alerts-profile');
  }
  return createAlertService(createAlertRepository(db, vault, profileId));
}

export { createAlertHousekeeping };
export type { AlertHousekeeping } from './repository';
export type * from './models';
export { createAlertsRouter } from './router';
export type { OpenAlerts } from './router';
export {
  enqueueEvaluation,
  evaluateJob,
  scheduleSweep,
  sweepJob,
} from './jobs';
export {
  connectionAttention,
  connectionKey,
} from './sources/connection-attention';
export { backupAttention } from './sources/backup-attention';
export { backupKeyChanged } from './sources/backup-key-changed';
export { readLargeTransactions } from './readers';
export type { FinancialReads } from './readers';
