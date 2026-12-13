import React from 'react';
import type { ReactNode } from 'react';

import { initServer } from '@actual-app/core/platform/client/connection';
import { renderHook, waitFor } from '@testing-library/react';

import { ServerProvider } from '#components/ServerContext';
import { createTestAppStore, TestProviders } from '#mocks';
import { loadUserData } from '#users/usersSlice';

import { useSyncServerStatus } from './useSyncServerStatus';

vi.mock(
  '@actual-app/core/platform/client/connection',
  () => import('#mocks/connection'),
);

function renderStatus({
  serverURL,
  signedIn,
}: {
  serverURL: string | null;
  signedIn: boolean;
}) {
  initServer({
    'get-server-url': async () => serverURL,
    'get-server-version': async () => ({ version: '1.0.0' }),
    'subscribe-get-login-methods': async () => ({ methods: [] }),
    'subscribe-needs-bootstrap': async () => ({ error: 'network-failure' }),
  });
  const store = createTestAppStore();
  if (signedIn) {
    store.dispatch(
      loadUserData({
        data: {
          offline: false,
          userName: 'owner',
          userId: 'owner',
          displayName: 'Owner',
          permission: 'ADMIN',
          loginMethod: 'password',
          tokenExpired: false,
          serverPrefs: {},
        },
      }),
    );
  }
  return renderHook(() => useSyncServerStatus(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <TestProviders store={store}>
        <ServerProvider>{children}</ServerProvider>
      </TestProviders>
    ),
  });
}

describe('useSyncServerStatus', () => {
  it('reads as offline while the app does not know its server', async () => {
    const { result } = renderStatus({ serverURL: null, signedIn: true });

    // There is no budgeting without a server: not knowing it is being cut
    // off from it, not a mode of its own.
    await waitFor(() => expect(result.current).toBe('offline'));
  });

  it('is online once the server is known and someone is signed in', async () => {
    const { result } = renderStatus({
      serverURL: 'https://money.example',
      signedIn: true,
    });

    await waitFor(() => expect(result.current).toBe('online'));
  });

  it('is offline with the server known but nobody signed in', async () => {
    const { result } = renderStatus({
      serverURL: 'https://money.example',
      signedIn: false,
    });

    await waitFor(() => expect(result.current).toBe('offline'));
  });
});
