import React from 'react';
import type { ReactNode } from 'react';

import { send } from '@actual-app/core/platform/client/connection';
import { renderHook, waitFor } from '@testing-library/react';
import { vi } from 'vitest';

import { ServerProvider } from '#components/ServerContext';
import { createTestAppStore, TestProviders } from '#mocks';
import { loadUserData } from '#users/usersSlice';

import { useBuiltInBankSyncProviders } from './useBuiltInBankSyncProviders';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(send).mockImplementation(async (name: string) =>
    name === 'get-server-url' ? 'http://fixture.test' : {},
  );
});

function renderAs(user: { offline: boolean; permission: string }) {
  const store = createTestAppStore();
  store.dispatch(
    loadUserData({ data: { ...user, userName: 'fixture-member' } as never }),
  );
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestProviders store={store}>
      <ServerProvider>{children}</ServerProvider>
    </TestProviders>
  );
  return renderHook(() => useBuiltInBankSyncProviders(), { wrapper });
}

// Each signed-in person sets up their own connectors (PROFILES.md), so a
// person without the administrator permission may configure every provider.
it('lets a signed-in person who is not an administrator configure every provider', async () => {
  const { result } = renderAs({ offline: false, permission: 'BASIC' });

  await waitFor(() => expect(result.current.syncServerStatus).toBe('online'));
  expect(result.current.providers.length).toBeGreaterThan(0);
  expect(
    result.current.providers.map(({ id, canConfigure }) => [id, canConfigure]),
  ).toEqual(result.current.providers.map(({ id }) => [id, true]));
});

it('offers no setup while the server cannot be reached', async () => {
  const { result } = renderAs({ offline: true, permission: 'ADMIN' });

  await waitFor(() => expect(result.current.syncServerStatus).toBe('offline'));
  expect(result.current.providers.every(p => !p.canConfigure)).toBe(true);
});
