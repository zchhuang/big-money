import { send } from '@actual-app/core/platform/client/connection';
import type { BankConnectionEntity } from '@actual-app/core/types/models';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { TestProviders } from '#mocks';

import { BankConnections } from './BankConnections';
import { LINK_POLL_MS, PENDING_LINK_KEY } from './useBankConnections';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const recent = new Date(Date.now() - 4 * 60_000).toISOString();
function connection(
  id: string,
  name: string,
  health: Partial<BankConnectionEntity['health']>,
  autoRefresh = true,
): BankConnectionEntity {
  return {
    provider: 'plaid',
    connectionId: id,
    institution: { id: null, name },
    autoRefresh,
    health: {
      state: 'healthy',
      action: null,
      code: null,
      message: null,
      lastSuccessAt: recent,
      lastFailureAt: null,
      nextRunAt: null,
      ...health,
    },
  };
}
const healthy = connection('conn-a', 'Fixture Credit Union', {});
const expired = connection('conn-b', 'Fixture Card Co', {
  state: 'action_needed',
  action: 'reauthorize',
  code: 'ITEM_LOGIN_REQUIRED',
  message: 'Sign in to this connection again.',
});
const started = {
  data: {
    sessionId: 'session-1',
    url: 'https://link.fixture.test/s',
    expiration: new Date(Date.now() + 30 * 60_000).toISOString(),
  },
};

type Handler = (args?: unknown) => unknown;
function serve(handlers: Record<string, Handler>) {
  vi.mocked(send).mockImplementation(
    (async (name: string, args?: unknown) =>
      handlers[name]?.(args) ?? {}) as typeof send,
  );
}
function renderSection() {
  return render(
    <TestProviders>
      <BankConnections />
    </TestProviders>,
  );
}
function row(name: string) {
  const item = screen
    .getAllByRole('listitem')
    .find(element => within(element).queryByText(name));
  if (!item) throw new Error(`No row for ${name}`);
  return within(item);
}
// Lets the link wait take one poll step.
async function poll() {
  await act(() => vi.advanceTimersByTimeAsync(LINK_POLL_MS));
}
function completions() {
  return vi
    .mocked(send)
    .mock.calls.filter(([name]) => name === 'bank-connection-link-complete');
}

beforeEach(() => {
  vi.mocked(send).mockReset();
  window.localStorage.clear();
  window.Actual.openURLInBrowser = vi.fn();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('BankConnections', () => {
  it('shows each connection with its freshness, and the fix only where it is needed', async () => {
    serve({ 'bank-connections-get': () => ({ data: [healthy, expired] }) });
    renderSection();

    expect(await screen.findByText('Fixture Credit Union')).toBeVisible();
    expect(row('Fixture Credit Union').getByRole('status')).toHaveTextContent(
      'ok · 4m',
    );
    expect(
      row('Fixture Credit Union').queryByRole('button', { name: 'Reconnect' }),
    ).toBeNull();
    expect(row('Fixture Card Co').getByRole('status')).toHaveTextContent(
      '! login expired',
    );
    expect(
      row('Fixture Card Co').getByText(
        'Sign in to this bank again to resume collecting.',
      ),
    ).toBeVisible();
    expect(row('Fixture Card Co').getByText('last ok 4m ago')).toBeVisible();
    expect(
      row('Fixture Card Co').getByRole('button', { name: 'Reconnect' }),
    ).toBeVisible();
  });

  it('stays hidden when the server has no bank connections set up', async () => {
    serve({
      'bank-connections-get': () => ({ error: 'plaid-not-configured' }),
    });
    const { container } = renderSection();
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('does not claim there are no banks when the list could not be read', async () => {
    serve({ 'bank-connections-get': () => ({ error: 'network-failure' }) });
    renderSection();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not reach the server',
    );
    expect(screen.queryByText(/No banks connected yet/)).toBeNull();
    expect(
      screen.getByText('Your connections could not be loaded.'),
    ).toBeVisible();
  });

  it('keeps a failed Refresh now on screen after the list reloads', async () => {
    serve({
      'bank-connections-get': () => ({ data: [healthy] }),
      'bank-connection-refresh': () => ({ error: 'jobs-not-running' }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Refresh now' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'does not refresh connections in the background',
    );
    expect(screen.getByRole('alert')).not.toHaveTextContent('jobs-not-running');
    expect(send).toHaveBeenCalledWith('bank-connection-refresh', {
      connectionId: 'conn-a',
    });
  });

  it('offers no Refresh now when the server refreshes nothing in the background', async () => {
    serve({
      'bank-connections-get': () => ({
        data: [connection('conn-a', 'Fixture Credit Union', {}, false)],
      }),
    });
    renderSection();
    expect(
      await screen.findByText(
        'Plaid · this server does not refresh in the background',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Refresh now' })).toBeNull();
  });

  it('connects a new bank in a new tab and shows it once the person finishes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let finished = false;
    serve({
      'bank-connections-get': () => ({ data: finished ? [healthy] : [] }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => {
        finished = true;
        return { data: { connectionId: 'conn-a' } };
      },
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect a bank' }),
    );
    expect(send).toHaveBeenCalledWith('bank-connection-link', {
      connectionId: undefined,
    });
    expect(window.Actual.openURLInBrowser).toHaveBeenCalledWith(
      'https://link.fixture.test/s',
    );
    expect(screen.getByText(/Finish signing in/)).toBeVisible();
    await poll();
    expect(await screen.findByText('Fixture Credit Union')).toBeVisible();
    expect(screen.queryByText(/Finish signing in/)).toBeNull();
    expect(window.localStorage.getItem(PENDING_LINK_KEY)).toBeNull();
  });

  it('reconnects in update mode for the broken connection', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve({
      'bank-connections-get': () => ({ data: [expired] }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => ({ error: 'plaid-link-pending' }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Reconnect' }),
    );
    expect(send).toHaveBeenCalledWith('bank-connection-link', {
      connectionId: 'conn-b',
    });
  });

  it('keeps waiting through a failed request, so a linked bank is not lost', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const answers = [
      { error: 'network-failure' },
      { error: 'plaid-provider-error' },
      { data: { connectionId: 'conn-a' } },
    ];
    serve({
      'bank-connections-get': () => ({ data: [] }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => answers.shift(),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect a bank' }),
    );
    await poll();
    await poll();
    expect(screen.getByText(/Finish signing in/)).toBeVisible();
    await poll();
    await waitFor(() =>
      expect(screen.queryByText(/Finish signing in/)).toBeNull(),
    );
    expect(completions()).toHaveLength(3);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('picks the wait up again after the page is left and reopened', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve({
      'bank-connections-get': () => ({ data: [] }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => ({ error: 'plaid-link-pending' }),
    });
    const first = renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect a bank' }),
    );
    first.unmount();

    serve({
      'bank-connections-get': () => ({ data: [healthy] }),
      'bank-connection-link-complete': () => ({
        data: { connectionId: 'conn-a' },
      }),
    });
    renderSection();
    expect(await screen.findByText(/Finish signing in/)).toBeVisible();
    await poll();
    await waitFor(() =>
      expect(screen.queryByText(/Finish signing in/)).toBeNull(),
    );
    expect(send).toHaveBeenLastCalledWith('bank-connections-get');
    expect(window.localStorage.getItem(PENDING_LINK_KEY)).toBeNull();
  });

  it('stops waiting when the person closed Plaid, and says so', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve({
      'bank-connections-get': () => ({ data: [] }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => ({ error: 'plaid-link-exited' }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect a bank' }),
    );
    await poll();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'closed before it finished',
    );
    expect(screen.queryByText(/Finish signing in/)).toBeNull();
    await poll();
    expect(completions()).toHaveLength(1);
  });

  it('forgets a sign-in the person stopped waiting for', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve({
      'bank-connections-get': () => ({ data: [] }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => ({ error: 'plaid-link-pending' }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect a bank' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Stop waiting' }));
    await poll();
    expect(completions()).toHaveLength(0);
    expect(window.localStorage.getItem(PENDING_LINK_KEY)).toBeNull();
  });

  it('asks before disconnecting, then removes the connection', async () => {
    let removed = false;
    serve({
      'bank-connections-get': () => ({ data: removed ? [] : [healthy] }),
      'bank-connection-remove': () => {
        removed = true;
        return { data: null };
      },
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Disconnect' }),
    );
    expect(send).not.toHaveBeenCalledWith(
      'bank-connection-remove',
      expect.anything(),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(send).toHaveBeenCalledWith('bank-connection-remove', {
      connectionId: 'conn-a',
    });
    expect(await screen.findByText(/No banks connected yet/)).toBeVisible();
  });
});
