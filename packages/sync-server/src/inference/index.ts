// Composition entry for the model layer (W11, docs/big-money/INFERENCE.md).
// Adapters, the policy and the key stay inside: other modules get a service
// that runs named tasks.
import type Database from 'better-sqlite3';

import type { createFinancialStore } from '#financial/store';
import { createVault } from '#plaid/vault';
import { createProfileSecrets } from '#profiles/secrets';

import { readBankTransactions } from './bank-transactions';
import { createCategorizeService } from './categorize-service';
import { createInferenceRepository } from './repository';
import { createInferenceService } from './service';
import { createInferenceSettingsService } from './settings-service';
import { createSuggestNamesService } from './suggest-names-service';

/**
 * One profile's model layer. Build it only for a profile the caller is a
 * member of (requireProfileMiddleware) or the owner of the job acting on it. `userId` is that person.
 */
export function createInference(
  db: Database.Database,
  vaultKey: Buffer,
  { profileId, userId }: { profileId: string; userId: string },
  /** The same profile's financial records, or null on a server without any. */
  financial: ReturnType<typeof createFinancialStore> | null,
  options: { now?: () => number; geminiUrl?: string; timeoutMs?: number } = {},
) {
  const { now = Date.now, geminiUrl, timeoutMs } = options;
  const repository = createInferenceRepository(
    db,
    createProfileSecrets(db, vaultKey),
    profileId,
    userId,
    createVault(vaultKey),
  );
  const tasks = createInferenceService(repository, {
    now,
    geminiUrl,
    timeoutMs,
  });
  const transactions = (ids: readonly string[]) =>
    financial ? readBankTransactions(financial, ids) : [];
  return {
    settings: createInferenceSettingsService(repository, now),
    tasks,
    ...createCategorizeService(tasks, transactions),
    ...createSuggestNamesService(tasks, transactions),
  };
}
export type Inference = ReturnType<typeof createInference>;

export type * from './models';
export { createInferenceRouter } from './router';
