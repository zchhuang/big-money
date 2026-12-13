import React from 'react';
import { MemoryRouter } from 'react-router';

import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock(
  '@actual-app/core/platform/client/connection',
  () => import('#mocks/connection'),
);

const OWNER = {
  offline: false,
  userName: 'owner',
  userId: 'owner',
  displayName: 'Owner',
  permission: 'ADMIN',
  loginMethod: 'account',
  tokenExpired: false,
  serverPrefs: {},
};

describe('LoggedInUser', () => {
  it('keeps the server menu open while a sync runs', async () => {
    // The test setup loads the store before this file's mock, so load
    // fresh modules that use the mocked backend connection.
    vi.resetModules();
    const { initServer, serverPush } =
      await import('@actual-app/core/platform/client/connection');
    const { configureTestAppStore, createTestQueryClient, TestProviders } =
      await import('#mocks');
    const { AuthProvider } = await import('#auth/AuthProvider');
    const { ServerProvider } = await import('./ServerContext');
    const { LoggedInUser } = await import('./LoggedInUser');
    initServer({
      'get-server-url': async () => 'https://money.example',
      'get-server-version': async () => ({ version: '1.0.0' }),
      'subscribe-get-login-methods': async () => ({ methods: [] }),
      'subscribe-needs-bootstrap': async () => ({ error: 'network-failure' }),
      'subscribe-get-user': async () => OWNER,
    });
    const queryClient = createTestQueryClient();
    render(
      <MemoryRouter>
        <TestProviders
          queryClient={queryClient}
          store={configureTestAppStore({ queryClient })}
        >
          <ServerProvider>
            <AuthProvider>
              <LoggedInUser />
            </AuthProvider>
          </ServerProvider>
        </TestProviders>
      </MemoryRouter>,
    );

    await userEvent.click(
      await screen.findByRole('button', { name: 'Server online' }),
    );
    expect(
      await screen.findByRole('button', { name: 'Invite someone' }),
    ).toBeVisible();

    // A newly opened budget syncs for the first time just after it shows,
    // so the owner may be opening this menu as that sync starts: the menu,
    // and the button that opens it, stay on screen while it runs.
    await act(async () => {
      serverPush('sync-event', { type: 'start' });
      await Promise.resolve();
    });
    // The open menu hides the rest of the page from the accessibility tree.
    expect(
      screen.getByRole('button', { name: 'Server online', hidden: true }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Invite someone' }),
    ).toBeVisible();

    await act(async () => {
      serverPush('sync-event', { type: 'success', tables: [] });
      await Promise.resolve();
    });
    expect(
      screen.getByRole('button', { name: 'Invite someone' }),
    ).toBeVisible();
  });
});
