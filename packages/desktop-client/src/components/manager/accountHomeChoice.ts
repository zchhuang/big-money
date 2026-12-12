import type { File } from '@actual-app/core/types/file';

/** The name of the budget made for an account that has none. */
export const FIRST_BUDGET_NAME = 'My budget';

export type AccountHome =
  | { kind: 'create'; budgetName: string }
  | { kind: 'open'; id: string }
  | { kind: 'download'; cloudFileId: string }
  | { kind: 'list' };

/**
 * What a signed-in account sees on the home route right after signing in:
 * its first budget is made for it, its only budget opens, and the list
 * appears for several budgets or one that cannot open. Any other time
 * (a new tab, after Switch file) `shouldAutoOpen` is false and the list
 * shows.
 */
export function chooseAccountHome({
  files,
  isOffline,
  shouldAutoOpen,
}: {
  files: readonly File[];
  isOffline: boolean;
  shouldAutoOpen: boolean;
}): AccountHome {
  if (isOffline || !shouldAutoOpen) {
    return { kind: 'list' };
  }
  if (files.length === 0) {
    return { kind: 'create', budgetName: FIRST_BUDGET_NAME };
  }
  if (files.length > 1) {
    return { kind: 'list' };
  }
  const [file] = files;
  switch (file.state) {
    case 'remote':
      return { kind: 'download', cloudFileId: file.cloudFileId };
    case 'local':
    case 'synced':
    case 'detached':
      return { kind: 'open', id: file.id };
    default:
      return { kind: 'list' };
  }
}

// Set by Log in and Sign up, used up by the account home's first decision.
// Kept in sessionStorage so a reload in between does not lose it.
const AUTO_OPEN_KEY = 'big-money-auto-open-pending';

/** Called on each sign-in, so the account home opens the budget once. */
export function markAutoOpenPending() {
  globalThis.sessionStorage?.setItem(AUTO_OPEN_KEY, '1');
}

/** True once after a sign-in; clears the flag. */
export function takeAutoOpenPending(): boolean {
  const isPending = globalThis.sessionStorage?.getItem(AUTO_OPEN_KEY) === '1';
  globalThis.sessionStorage?.removeItem(AUTO_OPEN_KEY);
  return isPending;
}
