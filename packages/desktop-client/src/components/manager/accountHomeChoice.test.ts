import type { File } from '@actual-app/core/types/file';

import { chooseAccountHome, FIRST_BUDGET_NAME } from './accountHomeChoice';

function local(id: string): File {
  return { id, name: id, state: 'local', hasKey: true };
}

function remote(cloudFileId: string): File {
  return {
    cloudFileId,
    groupId: `group-${cloudFileId}`,
    name: cloudFileId,
    hasKey: true,
    state: 'remote',
    owner: 'user-1',
    usersWithAccess: [],
  };
}

describe('chooseAccountHome', () => {
  it('creates the first budget for an account with none', () => {
    expect(
      chooseAccountHome({ files: [], isOffline: false, shouldAutoOpen: true }),
    ).toEqual({ kind: 'create', budgetName: FIRST_BUDGET_NAME });
    expect(FIRST_BUDGET_NAME).toBe('My budget');
  });

  it('does not create a budget while the server cannot be reached', () => {
    expect(
      chooseAccountHome({ files: [], isOffline: true, shouldAutoOpen: true }),
    ).toEqual({ kind: 'list' });
  });

  it('opens the only budget, downloading it when it is on the server only', () => {
    expect(
      chooseAccountHome({
        files: [local('budget-1')],
        isOffline: false,
        shouldAutoOpen: true,
      }),
    ).toEqual({ kind: 'open', id: 'budget-1' });
    expect(
      chooseAccountHome({
        files: [remote('cloud-1')],
        isOffline: false,
        shouldAutoOpen: true,
      }),
    ).toEqual({ kind: 'download', cloudFileId: 'cloud-1' });
  });

  it('shows the list once the only budget was opened for the person', () => {
    // They closed it on purpose; opening it again would trap them.
    expect(
      chooseAccountHome({
        files: [local('budget-1')],
        isOffline: false,
        shouldAutoOpen: false,
      }),
    ).toEqual({ kind: 'list' });
  });

  it('shows the list for several budgets or one that cannot open', () => {
    expect(
      chooseAccountHome({
        files: [local('budget-1'), remote('cloud-2')],
        isOffline: false,
        shouldAutoOpen: true,
      }),
    ).toEqual({ kind: 'list' });
    expect(
      chooseAccountHome({
        files: [
          {
            id: 'broken-1',
            name: 'broken-1',
            state: 'broken',
            cloudFileId: 'c',
            groupId: 'g',
            owner: 'user-1',
            hasKey: true,
          },
        ],
        isOffline: false,
        shouldAutoOpen: true,
      }),
    ).toEqual({ kind: 'list' });
  });
});

describe('the once-per-sign-in auto-open', () => {
  afterEach(() => {
    globalThis.sessionStorage.clear();
    vi.resetModules();
  });

  it('is pending only after a sign-in, and only once', async () => {
    const guard = await import('./accountHomeChoice');
    // A home reached any other way (a new tab, Switch file) shows the list.
    expect(guard.takeAutoOpenPending()).toBe(false);

    guard.markAutoOpenPending();
    expect(guard.takeAutoOpenPending()).toBe(true);
    expect(guard.takeAutoOpenPending()).toBe(false);
  });

  it('survives a reload between sign-in and the home', async () => {
    const first = await import('./accountHomeChoice');
    first.markAutoOpenPending();

    vi.resetModules();
    const reloaded = await import('./accountHomeChoice');
    expect(reloaded.takeAutoOpenPending()).toBe(true);
  });
});
