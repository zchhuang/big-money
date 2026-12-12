import * as fs from '#platform/server/fs';
import { sha256Hex } from '#shared/categorization/sha256';
import {
  emptyReviewState,
  validateReviewState,
} from '#shared/categorization/state';
import type {
  ReviewPersistence,
  ReviewState,
} from '#shared/categorization/types';

/**
 * Review feedback for one person and one budget, kept in the budget's folder
 * on this device. It is not part of the budget file: uploads send only the
 * database and metadata, so feedback is neither synced nor shared. A person
 * is the signed-in account; without one (the Node API with no server) there
 * is one person, `local`.
 */
export function reviewScope(budgetId: string, userId: string | null): string {
  return sha256Hex(JSON.stringify(['app', budgetId, userId ?? 'local']));
}

export function reviewStatePath(budgetDir: string, scope: string): string {
  return fs.join(budgetDir, 'categorization', `${scope}.json`);
}

export async function openAppReviewState(
  budgetDir: string,
  scope: string,
): Promise<ReviewPersistence> {
  const directory = fs.join(budgetDir, 'categorization');
  const filename = reviewStatePath(budgetDir, scope);
  let state: ReviewState;
  if (await fs.exists(filename)) {
    const parsed: unknown = JSON.parse(await fs.readFile(filename));
    // Unreadable feedback fails closed rather than starting over silently.
    validateReviewState(parsed, scope);
    state = parsed;
  } else {
    state = emptyReviewState(scope);
  }
  return {
    state,
    async save() {
      validateReviewState(state, scope);
      if (!(await fs.exists(directory))) {
        await fs.mkdir(directory);
      }
      await fs.writeFile(filename, JSON.stringify(state));
    },
  };
}
