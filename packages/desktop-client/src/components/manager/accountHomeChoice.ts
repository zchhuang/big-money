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
  hasRemoteList,
  shouldAutoOpen,
}: {
  files: readonly File[];
  isOffline: boolean;
  /** False when the server's list of budgets failed to load. */
  hasRemoteList: boolean;
  shouldAutoOpen: boolean;
}): AccountHome {
  if (isOffline || !shouldAutoOpen) {
    return { kind: 'list' };
  }
  if (files.length === 0) {
    // An unloaded server list is not an empty one: making a budget here
    // would duplicate "My budget" and hide the real ones.
    if (!hasRemoteList) {
      return { kind: 'list' };
    }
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

/**
 * The account home's decision: reads the sign-in flag before listing the
 * files and uses it up whatever happens (even a failed listing), unless the
 * run was cancelled (React StrictMode's first effect), so the next run gets
 * it. Returns null for a cancelled run.
 */
export async function decideAccountHome({
  loadFiles,
  isOffline,
  isCancelled,
}: {
  loadFiles: () => Promise<{ files: readonly File[]; hasRemoteList: boolean }>;
  isOffline: boolean;
  isCancelled: () => boolean;
}): Promise<AccountHome | null> {
  const shouldAutoOpen =
    globalThis.sessionStorage?.getItem(AUTO_OPEN_KEY) === '1';
  try {
    const { files, hasRemoteList } = await loadFiles();
    if (isCancelled()) {
      return null;
    }
    return chooseAccountHome({
      files,
      isOffline,
      hasRemoteList,
      shouldAutoOpen,
    });
  } finally {
    if (!isCancelled()) {
      globalThis.sessionStorage?.removeItem(AUTO_OPEN_KEY);
    }
  }
}
