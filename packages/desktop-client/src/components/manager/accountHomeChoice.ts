import type { File } from '@actual-app/core/types/file';

/** The name of the budget made for an account that has none. */
export const FIRST_BUDGET_NAME = 'My budget';

export type AccountHome =
  | { kind: 'create'; budgetName: string }
  | { kind: 'open'; id: string }
  | { kind: 'download'; cloudFileId: string }
  | { kind: 'list' };

/**
 * What a signed-in account sees on the home route: its first budget is made
 * for it, its only budget opens, and the list appears only for several
 * budgets, one that cannot open, or after it closed the auto-opened one.
 */
export function chooseAccountHome({
  files,
  isOffline,
  hasAutoOpened,
}: {
  files: readonly File[];
  isOffline: boolean;
  hasAutoOpened: boolean;
}): AccountHome {
  if (isOffline || hasAutoOpened) {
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

// The account whose budget was opened for it in this tab since it signed in.
// Kept in sessionStorage so a reload does not reopen a budget they closed.
const AUTO_OPENED_KEY = 'big-money-auto-opened-for';

export function hasAutoOpenedFor(userId: string): boolean {
  return globalThis.sessionStorage?.getItem(AUTO_OPENED_KEY) === userId;
}

export function markAutoOpenedFor(userId: string) {
  globalThis.sessionStorage?.setItem(AUTO_OPENED_KEY, userId);
}

/** Called on each sign-in, so a new sign-in opens the budget again. */
export function resetAutoOpened() {
  globalThis.sessionStorage?.removeItem(AUTO_OPENED_KEY);
}
