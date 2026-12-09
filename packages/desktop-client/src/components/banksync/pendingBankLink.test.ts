import { vi } from 'vitest';

import { readPendingBankLink, writePendingBankLink } from './pendingBankLink';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const SERVER = 'https://sync.fixture.test';
const scopeA = `${SERVER}|person-a|budget-1`;
const scopeB = `${SERVER}|person-b|budget-1`;
const pending = {
  sessionId: 'session-1',
  url: 'https://link.fixture.test/s',
  deadline: Date.now() + 60_000,
};

// The shared test setup loads the store, and the real `send` with it,
// before this file's mock; fresh imports get the mock.
async function app(userId: string | null) {
  vi.resetModules();
  const { send } = await import('@actual-app/core/platform/client/connection');
  vi.mocked(send).mockImplementation((async (name: string) =>
    name === 'subscribe-get-user'
      ? { offline: false, userId, tokenExpired: false }
      : name === 'get-budgets'
        ? []
        : {}) as typeof send);
  const users = await import('#users/usersSlice');
  const { createTestAppStore } = await import('#mocks');
  return { users, store: createTestAppStore() };
}

beforeEach(() => {
  window.localStorage.clear();
  writePendingBankLink(scopeA, pending);
  window.localStorage.setItem('unrelated-pref', 'kept');
});

describe('pending bank sign-ins across sign-out', () => {
  it('are forgotten when the person signs out', async () => {
    const { users, store } = await app(null);
    await store.dispatch(users.signOut({ explicit: true }));
    expect(readPendingBankLink(scopeA)).toBeNull();
    expect(window.localStorage.getItem('unrelated-pref')).toBe('kept');
  });

  it('survive a session that expired, so a finished sign-in completes after signing in again', async () => {
    const { users, store } = await app('person-a');
    await store.dispatch(users.signOut());
    await store.dispatch(users.loggedIn());
    expect(readPendingBankLink(scopeA)?.sessionId).toBe('session-1');
  });

  it('are forgotten when another account signs in on this browser', async () => {
    writePendingBankLink(scopeB, { ...pending, sessionId: 'session-b' });
    const { users, store } = await app('person-b');
    await store.dispatch(users.loggedIn());
    expect(readPendingBankLink(scopeA)).toBeNull();
    expect(readPendingBankLink(scopeB)?.sessionId).toBe('session-b');
  });

  it('still load the file list when reading the user fails', async () => {
    vi.resetModules();
    const { send } =
      await import('@actual-app/core/platform/client/connection');
    vi.mocked(send).mockImplementation((async (name: string) => {
      if (name === 'subscribe-get-user') throw new Error('offline');
      return name === 'get-budgets' ? [] : {};
    }) as typeof send);
    const users = await import('#users/usersSlice');
    const { createTestAppStore } = await import('#mocks');
    await createTestAppStore().dispatch(users.loggedIn());
    expect(send).toHaveBeenCalledWith('get-budgets');
    expect(readPendingBankLink(scopeA)?.sessionId).toBe('session-1');
  });
});
