import React from 'react';

import {
  initServer,
  serverPush,
} from '@actual-app/core/platform/client/connection';
import { act, render, screen } from '@testing-library/react';

import { ServerProvider } from '#components/ServerContext';
import { createTestAppStore, TestProviders } from '#mocks';
import { setPrefs } from '#prefs/prefsSlice';
import { loadUserData } from '#users/usersSlice';

import { SyncStatusLine } from './SyncStatusLine';

vi.mock(
  '@actual-app/core/platform/client/connection',
  () => import('#mocks/connection'),
);

function renderLine({ serverOnline }: { serverOnline: boolean }) {
  initServer({
    'get-server-url': async () => 'https://money.example',
    'get-server-version': async () => ({ version: '1.0.0' }),
    'subscribe-get-login-methods': async () => ({ methods: [] }),
    'subscribe-needs-bootstrap': async () => ({ error: 'network-failure' }),
  });
  const store = createTestAppStore();
  store.dispatch(
    setPrefs({
      local: { id: 'budget', cloudFileId: 'cloud-budget' },
      global: {},
      synced: {},
    }),
  );
  store.dispatch(
    loadUserData({
      data: {
        offline: !serverOnline,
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
  const line = (
    <TestProviders store={store}>
      <ServerProvider>
        <SyncStatusLine />
      </ServerProvider>
    </TestProviders>
  );
  return { ...render(line), line };
}

describe('SyncStatusLine', () => {
  it('says offline, not synced, while the server cannot be reached and nothing has synced', async () => {
    renderLine({ serverOnline: false });

    expect(await screen.findByText('Offline')).toBeVisible();
    expect(screen.queryByText('Synced')).toBeNull();
  });

  it('says synced only once a sync has succeeded', async () => {
    const { unmount, line } = renderLine({ serverOnline: true });

    expect(await screen.findByText('Not synced yet')).toBeVisible();
    expect(screen.queryByText('Synced')).toBeNull();

    await act(async () => {
      serverPush('sync-event', { type: 'start' });
      await Promise.resolve();
    });
    expect(screen.getByText('Syncing…')).toBeVisible();

    await act(async () => {
      serverPush('sync-event', { type: 'success', tables: [] });
      await Promise.resolve();
    });
    expect(screen.getByText('Synced')).toBeVisible();

    // The phone sidebar mounts each time it opens: it still knows.
    unmount();
    render(line);
    expect(await screen.findByText('Synced')).toBeVisible();
  });
});
