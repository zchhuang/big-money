import type { File } from '@actual-app/core/types/file';

import {
  chooseAccountHome,
  decideAccountHome,
  FIRST_BUDGET_NAME,
  markAutoOpenPending,
  takeAutoOpenPending,
} from './accountHomeChoice';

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
      chooseAccountHome({
        files: [],
        isOffline: false,
        hasRemoteList: true,
        shouldAutoOpen: true,
      }),
    ).toEqual({ kind: 'create', budgetName: FIRST_BUDGET_NAME });
    expect(FIRST_BUDGET_NAME).toBe('My budget');
  });

  it('does not create a budget while the server cannot be reached', () => {
    expect(
      chooseAccountHome({
        files: [],
        isOffline: true,
        hasRemoteList: true,
        shouldAutoOpen: true,
      }),
    ).toEqual({ kind: 'list' });
  });

  it('does not create a budget when the server list failed to load', () => {
    // A failed /list-user-files must not read as "no budgets": that would
    // make a second "My budget" and hide the real ones.
    expect(
      chooseAccountHome({
        files: [],
        isOffline: false,
        hasRemoteList: false,
        shouldAutoOpen: true,
      }),
    ).toEqual({ kind: 'list' });
  });

  it('opens the only budget, downloading it when it is on the server only', () => {
    expect(
      chooseAccountHome({
        files: [local('budget-1')],
        isOffline: false,
        hasRemoteList: true,
        shouldAutoOpen: true,
      }),
    ).toEqual({ kind: 'open', id: 'budget-1' });
    expect(
      chooseAccountHome({
        files: [remote('cloud-1')],
        isOffline: false,
        hasRemoteList: true,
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
        hasRemoteList: true,
        shouldAutoOpen: false,
      }),
    ).toEqual({ kind: 'list' });
  });

  it('shows the list for several budgets or one that cannot open', () => {
    expect(
      chooseAccountHome({
        files: [local('budget-1'), remote('cloud-2')],
        isOffline: false,
        hasRemoteList: true,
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
        hasRemoteList: true,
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

describe('deciding the home after a sign-in', () => {
  afterEach(() => {
    globalThis.sessionStorage.clear();
  });

  it('uses up the flag even when listing the files fails', async () => {
    markAutoOpenPending();
    await expect(
      decideAccountHome({
        loadFiles: () => Promise.reject(new Error('network')),
        isOffline: false,
        isCancelled: () => false,
      }),
    ).rejects.toThrow('network');
    expect(takeAutoOpenPending()).toBe(false);
  });

  it('keeps the flag for the next run when this one was cancelled', async () => {
    markAutoOpenPending();
    const home = await decideAccountHome({
      loadFiles: async () => ({ files: [], hasRemoteList: true }),
      isOffline: false,
      isCancelled: () => true,
    });
    expect(home).toBeNull();

    const next = await decideAccountHome({
      loadFiles: async () => ({ files: [], hasRemoteList: true }),
      isOffline: false,
      isCancelled: () => false,
    });
    expect(next).toEqual({ kind: 'create', budgetName: FIRST_BUDGET_NAME });
    expect(takeAutoOpenPending()).toBe(false);
  });
});
