import { MemoryRouter } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  BankConnectionEntity,
  BankConnectionHistory,
} from '@actual-app/core/types/models';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { accountQueries } from '#accounts';
import { UnreadCount } from '#components/alerts/UnreadCount';
import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { AddToBudgetProvider } from './AddToBudgetProvider';
import { BankConnections } from './BankConnections';
import { readPendingBankLink, writePendingBankLink } from './pendingBankLink';
import {
  HISTORY_POLL_MS,
  LINK_MAX_FAILURES,
  LINK_POLL_MS,
  LIST_POLL_LIMIT_MS,
  LIST_POLL_MS,
} from './useBankConnections';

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
  refreshEveryMs: number | null = 6 * 3_600_000,
  history: BankConnectionEntity['history'] = null,
): BankConnectionEntity {
  return {
    provider: 'plaid',
    connectionId: id,
    institution: { id: null, name },
    refreshEveryMs,
    history,
    investments: null,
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

// Whose sign-in this is: server, signed-in account, budget.
const SCOPE = 'https://sync.fixture.test|person-a|budget-1';
const OTHER_SCOPE = 'https://sync.fixture.test|person-b|budget-1';

type Handler = (args?: unknown) => unknown;
// Answers when a test does not say: no financial module, no budget accounts.
const DEFAULTS: Record<string, Handler> = {
  'financial-accounts-get': () => ({ error: 'financial-not-configured' }),
};
function serve(handlers: Record<string, Handler>, scope = SCOPE) {
  vi.mocked(send).mockImplementation((async (name: string, args?: unknown) => {
    if (name === 'bank-connection-link-scope' && !handlers[name]) {
      return { data: scope };
    }
    const handler = handlers[name] ?? DEFAULTS[name];
    return handler?.(args) ?? {};
  }) as typeof send);
}
// The budget's accounts, as the app's account cache holds them.
let budgetAccounts: Array<Record<string, unknown>> = [];
function renderSection(store = createTestAppStore()) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(accountQueries.lists(), budgetAccounts);
  return render(
    <MemoryRouter>
      <TestProviders store={store} queryClient={queryClient}>
        <AddToBudgetProvider>
          <BankConnections />
        </AddToBudgetProvider>
      </TestProviders>
    </MemoryRouter>,
  );
}
// The tab opened inside the click; its address is set once Link starts.
let tab: { location: { href: string }; opener: unknown; close: () => void };
function stored(scope = SCOPE) {
  return readPendingBankLink(scope);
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
  budgetAccounts = [];
  window.localStorage.clear();
  window.Actual.openURLInBrowser = vi.fn();
  tab = { location: { href: '' }, opener: window, close: vi.fn() };
  window.open = vi.fn(() => tab as unknown as Window);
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
    expect(
      row('Fixture Card Co').queryByRole('button', { name: 'Refresh now' }),
    ).toBeNull();
  });

  it('says the server owner must add Plaid keys, and offers no other way to connect', async () => {
    serve({
      'bank-connections-get': () => ({ error: 'plaid-not-configured' }),
    });
    renderSection();
    expect(
      await screen.findByText(
        'Connecting accounts is not set up on this server',
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: /Read the Plaid setup guide/ }),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: /Connect/ })).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('says when the budget is not on the server yet, without blaming Plaid', async () => {
    serve({
      'bank-connections-get': () => ({ error: 'budget-not-synced' }),
    });
    renderSection();
    expect(
      await screen.findByText('This budget is not on your server yet'),
    ).toBeVisible();
    expect(screen.queryByText(/Plaid keys/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Connect/ })).toBeNull();
  });

  it('does not claim there are no banks when the list could not be read', async () => {
    serve({ 'bank-connections-get': () => ({ error: 'network-failure' }) });
    renderSection();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not reach the server',
    );
    expect(screen.queryByText(/Nothing connected yet/)).toBeNull();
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
        data: [connection('conn-a', 'Fixture Credit Union', {}, null)],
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
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    expect(send).toHaveBeenCalledWith('bank-connection-link', {
      connectionId: undefined,
    });
    expect(window.open).toHaveBeenCalledWith('', '_blank');
    expect(tab.opener).toBeNull();
    expect(tab.location.href).toBe('https://link.fixture.test/s');
    expect(screen.getByText(/Finish signing in/)).toBeVisible();
    await poll();
    expect(await screen.findByText('Fixture Credit Union')).toBeVisible();
    expect(screen.queryByText(/Finish signing in/)).toBeNull();
    expect(stored()).toBeNull();
  });

  it('checks at once when the person comes back to the app', async () => {
    // On a phone the app sleeps while the person is at their bank, and the
    // server finishes the sign-in meanwhile: coming back shows it at once.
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
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    expect(completions()).toHaveLength(0);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(completions()).toHaveLength(1), {
      timeout: 500,
    });
    expect(await screen.findByText('Fixture Credit Union')).toBeVisible();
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
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    // Each failure waits twice as long before asking again.
    await act(() => vi.advanceTimersByTimeAsync(LINK_POLL_MS));
    await act(() => vi.advanceTimersByTimeAsync(LINK_POLL_MS * 2));
    expect(screen.getByText(/Finish signing in/)).toBeVisible();
    await act(() => vi.advanceTimersByTimeAsync(LINK_POLL_MS * 4));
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
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    first.unmount();

    serve({
      'bank-connections-get': () => ({ data: [healthy] }),
      'bank-connection-link-complete': () => ({
        data: { connectionId: 'conn-a' },
      }),
    });
    renderSection();
    expect(
      await screen.findByText(/Open the bank sign-in to finish/),
    ).toBeVisible();
    await poll();
    await waitFor(() =>
      expect(screen.queryByText(/Open the bank sign-in to finish/)).toBeNull(),
    );
    // The list reloads after the sign-in completes.
    const names = vi.mocked(send).mock.calls.map(([name]) => name);
    expect(names.lastIndexOf('bank-connections-get')).toBeGreaterThan(
      names.indexOf('bank-connection-link-complete'),
    );
    expect(stored()).toBeNull();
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
      await screen.findByRole('button', { name: 'Connect an account' }),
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
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Stop waiting' }));
    await poll();
    expect(completions()).toHaveLength(0);
    expect(stored()).toBeNull();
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
    expect(await screen.findByText(/Nothing connected yet/)).toBeVisible();
  });

  it("never shows another person's pending sign-in on a shared browser", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    writePendingBankLink(OTHER_SCOPE, {
      sessionId: 'session-b',
      url: 'https://link.fixture.test/person-b',
      deadline: Date.now() + 60_000,
    });
    serve({
      'bank-connections-get': () => ({ data: [] }),
      'bank-connection-link-complete': () => ({ error: 'plaid-link-pending' }),
    });
    renderSection();
    expect(await screen.findByText(/Nothing connected yet/)).toBeVisible();
    await poll();
    expect(
      screen.queryByText(/Finish signing in|Open the bank sign-in/),
    ).toBeNull();
    expect(completions()).toHaveLength(0);
    // Still there for the person it belongs to.
    expect(stored(OTHER_SCOPE)?.sessionId).toBe('session-b');
  });

  it('replaces a connection Plaid no longer has with a new one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let replaced = false;
    const gone = connection('conn-b', 'Fixture Card Co', {
      state: 'action_needed',
      action: 'reconnect',
      code: 'PLAID_ITEM_NOT_FOUND',
    });
    serve({
      'bank-connections-get': () => ({ data: replaced ? [healthy] : [gone] }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => {
        replaced = true;
        return { data: { connectionId: 'conn-a' } };
      },
      'bank-connection-remove': () => ({ data: null }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Reconnect' }),
    );
    expect(send).toHaveBeenCalledWith('bank-connection-link', {
      connectionId: undefined,
    });
    expect(send).not.toHaveBeenCalledWith('bank-connection-remove', {
      connectionId: 'conn-b',
    });
    await poll();
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('bank-connection-remove', {
        connectionId: 'conn-b',
      }),
    );
    expect(await screen.findByText('Fixture Credit Union')).toBeVisible();
  });

  it('starts a new connection when update mode cannot repair the old one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve({
      'bank-connections-get': () => ({ data: [expired] }),
      'bank-connection-link': args =>
        (args as { connectionId?: string }).connectionId
          ? { error: 'plaid-item-needs-new-link' }
          : started,
      'bank-connection-link-complete': () => ({ error: 'plaid-link-pending' }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Reconnect' }),
    );
    expect(await screen.findByText(/Finish signing in/)).toBeVisible();
    expect(stored()).toMatchObject({ replaces: 'conn-b' });
    expect(stored()?.connectionId).toBeUndefined();
    expect(tab.location.href).toBe('https://link.fixture.test/s');
  });

  it('backs off and stops asking after repeated failures, keeping the wait for later', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve({
      'bank-connections-get': () => ({ data: [] }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => ({
        error: 'plaid-provider-error',
      }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    await act(() => vi.advanceTimersByTimeAsync(LINK_POLL_MS));
    expect(completions()).toHaveLength(1);
    // The second attempt waits twice as long.
    await act(() => vi.advanceTimersByTimeAsync(LINK_POLL_MS));
    expect(completions()).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    expect(completions()).toHaveLength(LINK_MAX_FAILURES);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Plaid could not complete that request',
    );
    expect(stored()?.sessionId).toBe('session-1');
  });

  it('keeps the wait when the session ends, so a finished sign-in is not lost', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve({
      'bank-connections-get': () => ({ data: [] }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => ({ error: 'token-expired' }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    await poll();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your session ended',
    );
    expect(stored()?.sessionId).toBe('session-1');
  });

  it('says when the browser blocked the sign-in tab', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.open = vi.fn(() => null);
    serve({
      'bank-connections-get': () => ({ data: [] }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => ({ error: 'plaid-link-pending' }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    expect(
      await screen.findByText(/Open the bank sign-in to finish/),
    ).toBeVisible();
    expect(screen.queryByText(/in the new tab/)).toBeNull();
    await userEvent.click(
      screen.getByRole('button', { name: 'Open bank sign-in' }),
    );
    // Without an opener, so Plaid's page cannot reach back into the app.
    expect(window.open).toHaveBeenLastCalledWith(
      'https://link.fixture.test/s',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('stops asking about the sign-in once the page is closed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve({
      'bank-connections-get': () => ({ data: [] }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => ({ error: 'plaid-link-pending' }),
    });
    const view = renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    await poll();
    expect(completions()).toHaveLength(1);
    view.unmount();
    await poll();
    await poll();
    expect(completions()).toHaveLength(1);
  });

  it('stops polling the list when a refresh never finishes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve({
      'bank-connections-get': () => ({
        data: [
          connection('conn-a', 'Fixture Credit Union', { state: 'refreshing' }),
        ],
      }),
    });
    renderSection();
    await screen.findByText('Fixture Credit Union');
    const reads = () =>
      vi
        .mocked(send)
        .mock.calls.filter(([name]) => name === 'bank-connections-get').length;
    await act(() => vi.advanceTimersByTimeAsync(LIST_POLL_MS * 2));
    expect(reads()).toBeGreaterThan(1);
    await act(() => vi.advanceTimersByTimeAsync(LIST_POLL_LIMIT_MS));
    const settled = reads();
    await act(() => vi.advanceTimersByTimeAsync(LIST_POLL_MS * 4));
    expect(reads()).toBe(settled);
  });

  it('brings the connection an alert named into view, and marks it', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    serve({ 'bank-connections-get': () => ({ data: [healthy, expired] }) });
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(accountQueries.lists(), budgetAccounts);
    render(
      <MemoryRouter>
        <TestProviders queryClient={queryClient}>
          <AddToBudgetProvider>
            <BankConnections focusConnection="conn-b" />
          </AddToBudgetProvider>
        </TestProviders>
      </MemoryRouter>,
    );
    await screen.findByText('Fixture Card Co');
    const target = screen
      .getAllByRole('listitem')
      .find(item => within(item).queryByText('Fixture Card Co'));
    const other = screen
      .getAllByRole('listitem')
      .find(item => within(item).queryByText('Fixture Credit Union'));
    expect(target).toHaveAttribute('aria-current', 'true');
    expect(other).not.toHaveAttribute('aria-current');
    await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
    expect(scrolled.mock.contexts[0]).toBe(target);
  });

  it('updates the alerts count when a refresh ends, without waiting for its poll', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let state: 'refreshing' | 'action_needed' = 'refreshing';
    serve({
      'bank-connections-get': () => ({
        data: [
          connection(
            'conn-a',
            'Fixture Credit Union',
            state === 'refreshing'
              ? { state }
              : { state, action: 'reauthorize', code: 'ITEM_LOGIN_REQUIRED' },
          ),
        ],
      }),
      // The server raised the alert once the refresh's result was recorded.
      'alerts-get': () => ({
        data: {
          enabled: true,
          alerts: [],
          unread: state === 'refreshing' ? 0 : 1,
        },
      }),
    });
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(accountQueries.lists(), budgetAccounts);
    render(
      <MemoryRouter>
        <TestProviders queryClient={queryClient}>
          <UnreadCount />
          <AddToBudgetProvider>
            <BankConnections />
          </AddToBudgetProvider>
        </TestProviders>
      </MemoryRouter>,
    );
    await screen.findByText('Fixture Credit Union');
    expect(screen.queryByText(/unread/)).not.toBeInTheDocument();

    state = 'action_needed';
    // One list poll sees the refresh end: far less than the inbox's minute.
    await act(() => vi.advanceTimersByTimeAsync(LIST_POLL_MS + 100));
    expect(await screen.findByText(/1 unread/)).toBeInTheDocument();
  });

  it('marks a connection that stopped refreshing as stale, not ok', async () => {
    serve({
      'bank-connections-get': () => ({
        data: [
          connection('conn-a', 'Fixture Credit Union', {
            state: 'stale',
            lastSuccessAt: new Date(Date.now() - 14 * 3_600_000).toISOString(),
          }),
        ],
      }),
    });
    renderSection();
    expect(
      await screen.findByText(
        'This has not refreshed for a while. Try Refresh now.',
      ),
    ).toBeVisible();
    expect(row('Fixture Credit Union').getByRole('status')).toHaveTextContent(
      '! stale · 14h',
    );
  });

  it('keeps a sign-in started before the page knew whose it is', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let giveScope: ((value: unknown) => void) | undefined;
    serve({
      'bank-connections-get': () => ({ data: [] }),
      'bank-connection-link-scope': () =>
        new Promise(resolve => {
          giveScope = resolve;
        }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => ({ error: 'plaid-link-pending' }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    expect(await screen.findByText(/Finish signing in/)).toBeVisible();
    expect(stored()).toBeNull();
    await act(async () => giveScope?.({ data: SCOPE }));
    expect(stored()?.sessionId).toBe('session-1');
  });

  it('forgets an earlier sign-in once one started before the page loaded is stopped', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    writePendingBankLink(SCOPE, {
      sessionId: 'session-earlier',
      url: 'https://link.fixture.test/earlier',
      deadline: Date.now() + 60_000,
    });
    let giveScope: ((value: unknown) => void) | undefined;
    serve({
      'bank-connections-get': () => ({ data: [] }),
      'bank-connection-link-scope': () =>
        new Promise(resolve => {
          giveScope = resolve;
        }),
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => ({ error: 'plaid-link-pending' }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Stop waiting' }),
    );
    await act(async () => giveScope?.({ data: SCOPE }));
    expect(stored()).toBeNull();
  });

  it('explains a connection the server cannot read instead of removing it', async () => {
    serve({
      'bank-connections-get': () => ({ data: [healthy] }),
      'bank-connection-remove': () => ({ error: 'plaid-token-unreadable' }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Disconnect' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /server cannot read this connection/,
    );
  });
});

describe('investment history', () => {
  function brokerage(
    history: Omit<BankConnectionHistory, 'reason'> & {
      reason?: BankConnectionHistory['reason'];
    },
  ) {
    return connection('conn-i', 'Fixture Brokerage', {}, 6 * 3_600_000, {
      reason: null,
      ...history,
    });
  }
  const target = '2024-12-11';
  // The server's today: two years after the target.
  const today = '2026-12-11';

  it('loads history on request and shows it loading until it is complete', async () => {
    let state: 'incomplete' | 'loading' | 'complete' = 'incomplete';
    serve({
      'bank-connections-get': () => ({
        data: [
          brokerage({
            from: state === 'complete' ? target : '2026-11-11',
            to: today,
            target,
            state,
          }),
        ],
      }),
      'bank-connection-load-history': () => {
        state = 'loading';
        return { data: { jobId: 'job-1', joined: false } };
      },
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    expect(
      await row('Fixture Brokerage').findByText(
        'Investment activity since Nov 2026',
      ),
    ).toBeVisible();
    await userEvent.click(
      row('Fixture Brokerage').getByRole('button', {
        name: 'Load history for Fixture Brokerage',
      }),
    );
    expect(send).toHaveBeenCalledWith('bank-connection-load-history', {
      connectionId: 'conn-i',
    });
    expect(
      await row('Fixture Brokerage').findByText(
        'Loading investment history · since Nov 2026',
      ),
    ).toBeVisible();
    expect(
      row('Fixture Brokerage').queryByRole('button', {
        name: 'Load history for Fixture Brokerage',
      }),
    ).toBeNull();

    state = 'complete';
    await act(
      () => new Promise(resolve => setTimeout(resolve, LIST_POLL_MS + 500)),
    );
    expect(
      await row('Fixture Brokerage').findByText(
        'Investment activity since Dec 2024',
      ),
    ).toBeVisible();
    expect(
      row('Fixture Brokerage').queryByRole('button', {
        name: 'Load history for Fixture Brokerage',
      }),
    ).toBeNull();
  }, 15_000);

  it('says a load stopped and offers it again', async () => {
    serve({
      'bank-connections-get': () => ({
        data: [brokerage({ from: null, to: null, target, state: 'failed' })],
      }),
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    expect(
      await row('Fixture Brokerage').findByText(
        'Loading investment history stopped',
      ),
    ).toBeVisible();
    expect(
      row('Fixture Brokerage').getByRole('button', {
        name: 'Load history for Fixture Brokerage',
      }),
    ).toBeVisible();
  });

  it.each([
    ['wait', 'Plaid could not be reached. Try again later.'],
    ['reauthorize', 'Sign in to this bank again, then load history.'],
    ['unsupported', 'This connection has no investment history to load.'],
    ['fix_input', "Plaid's investment history could not be read."],
    ['configuration', 'The server is not set up to load it.'],
  ] as const)('says why a load stopped when it was %s', async (reason, why) => {
    serve({
      'bank-connections-get': () => ({
        data: [
          brokerage({ from: null, to: null, target, state: 'failed', reason }),
        ],
      }),
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    expect(
      await row('Fixture Brokerage').findByText(
        `Loading investment history stopped. ${why}`,
      ),
    ).toBeVisible();
  });

  it('explains a refused load', async () => {
    serve({
      'bank-connections-get': () => ({
        data: [
          brokerage({ from: null, to: null, target, state: 'incomplete' }),
        ],
      }),
      'bank-connection-load-history': () => ({ error: 'jobs-not-running' }),
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    await userEvent.click(
      await row('Fixture Brokerage').findByRole('button', {
        name: 'Load history for Fixture Brokerage',
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'does not refresh connections in the background',
    );
  });

  it.each([
    [
      'the server runs no background jobs',
      connection('conn-i', 'Fixture Brokerage', {}, null, {
        from: null,
        to: null,
        target,
        state: 'incomplete',
        reason: null,
      }),
    ],
    [
      'the bank needs the person to sign in again',
      connection(
        'conn-i',
        'Fixture Brokerage',
        { state: 'action_needed', action: 'reauthorize' },
        6 * 3_600_000,
        {
          from: null,
          to: null,
          target,
          state: 'failed',
          reason: 'reauthorize',
        },
      ),
    ],
  ])('offers no Load history when %s', async (_, entity) => {
    serve({ 'bank-connections-get': () => ({ data: [entity] }) });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    expect(screen.queryByRole('button', { name: /^Load history/ })).toBeNull();
  });

  it('explains a load refused for a connection without investments', async () => {
    serve({
      'bank-connections-get': () => ({
        data: [
          brokerage({ from: null, to: null, target, state: 'incomplete' }),
        ],
      }),
      'bank-connection-load-history': () => ({
        error: 'plaid-product-not-initialized',
      }),
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    await userEvent.click(
      await row('Fixture Brokerage').findByRole('button', {
        name: 'Load history for Fixture Brokerage',
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'has no investment accounts to load',
    );
  });

  it('says a failed load stopped, even when the latest days lag behind', async () => {
    serve({
      'bank-connections-get': () => ({
        data: [
          brokerage({
            from: '2026-06-01',
            to: '2026-10-15',
            target,
            state: 'failed',
          }),
        ],
      }),
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    expect(await row('Fixture Brokerage').findByText(/stopped/)).toBeVisible();
  });

  it('shows the span read when the latest days lag behind', async () => {
    serve({
      'bank-connections-get': () => ({
        data: [
          brokerage({
            from: target,
            to: '2026-10-15',
            target,
            state: 'complete',
          }),
        ],
      }),
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    const line = await row('Fixture Brokerage').findByText(
      'Investment activity Dec 2024 – Oct 2026',
    );
    expect(line).toHaveAttribute('aria-live', 'polite');
  });

  it('keeps checking, more slowly, on a load that outlasts the poll limit', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve({
      'bank-connections-get': () => ({
        data: [brokerage({ from: null, to: null, target, state: 'loading' })],
      }),
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    const reads = () =>
      vi
        .mocked(send)
        .mock.calls.filter(([name]) => name === 'bank-connections-get').length;
    await act(() => vi.advanceTimersByTimeAsync(LIST_POLL_LIMIT_MS + 1_000));
    const settled = reads();
    await act(() => vi.advanceTimersByTimeAsync(LIST_POLL_MS * 4));
    expect(reads()).toBe(settled);
    await act(() => vi.advanceTimersByTimeAsync(HISTORY_POLL_MS));
    expect(reads()).toBeGreaterThan(settled);
  });

  it('offers no history for a connection without investments', async () => {
    serve({ 'bank-connections-get': () => ({ data: [healthy] }) });
    renderSection();
    await screen.findByText('Fixture Credit Union');
    expect(screen.queryByRole('button', { name: /^Load history/ })).toBeNull();
    expect(screen.queryByText(/Investment activity/)).toBeNull();
  });
});

describe('adding investments', () => {
  const addable = {
    ...connection('conn-i', 'Fixture Brokerage', {}),
    investments: 'can_add' as const,
  };
  function addButton() {
    return row('Fixture Brokerage').findByRole('button', {
      name: 'Add investments for Fixture Brokerage',
    });
  }

  it('adds investments to a connection that has an investment account', async () => {
    let added = false;
    serve({
      'bank-connections-get': () => ({
        data: [added ? { ...addable, investments: 'collected' } : addable],
      }),
      'bank-connection-add-investments': () => {
        added = true;
        return { data: { status: 'added' } };
      },
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    await userEvent.click(await addButton());
    expect(send).toHaveBeenCalledWith('bank-connection-add-investments', {
      connectionId: 'conn-i',
    });
    await waitFor(() =>
      expect(
        row('Fixture Brokerage').queryByRole('button', {
          name: /^Add investments/,
        }),
      ).toBeNull(),
    );
  });

  it('asks for consent in update mode, then adds investments once it is given', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let consented = false;
    serve({
      'bank-connections-get': () => ({ data: [addable] }),
      'bank-connection-add-investments': () =>
        consented
          ? { data: { status: 'added' } }
          : { error: 'plaid-consent-required' },
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => {
        consented = true;
        return { data: { connectionId: 'conn-i' } };
      },
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    await userEvent.click(await addButton());
    expect(
      await row('Fixture Brokerage').findByText(
        'Plaid needs your permission to read investments for this connection.',
      ),
    ).toBeVisible();
    expect(window.open).not.toHaveBeenCalled();
    await userEvent.click(
      row('Fixture Brokerage').getByRole('button', {
        name: 'Allow investments for Fixture Brokerage',
      }),
    );
    expect(send).toHaveBeenCalledWith('bank-connection-link', {
      connectionId: 'conn-i',
      product: 'investments',
    });
    expect(stored()).toMatchObject({ product: 'investments' });
    await poll();
    await waitFor(() =>
      expect(
        vi
          .mocked(send)
          .mock.calls.filter(
            ([name]) => name === 'bank-connection-add-investments',
          ),
      ).toHaveLength(2),
    );
  });

  it('adds investments once a consent sign-in finishes after a reload', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    writePendingBankLink(SCOPE, {
      sessionId: 'session-1',
      url: 'https://link.fixture.test/s',
      deadline: Date.now() + 60_000,
      connectionId: 'conn-i',
      product: 'investments',
    });
    serve({
      'bank-connections-get': () => ({ data: [addable] }),
      'bank-connection-add-investments': () => ({ data: { status: 'added' } }),
      'bank-connection-link-complete': () => ({
        data: { connectionId: 'conn-i' },
      }),
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    await poll();
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('bank-connection-add-investments', {
        connectionId: 'conn-i',
      }),
    );
  });

  it('keeps one connection busy while another one finishes adding', async () => {
    const other = {
      ...connection('conn-j', 'Fixture Credit Union', {}),
      investments: 'can_add' as const,
    };
    const finish: Record<string, () => void> = {};
    serve({
      'bank-connections-get': () => ({ data: [addable, other] }),
      'bank-connection-add-investments': args =>
        new Promise(resolve => {
          const id =
            typeof args === 'object' && args !== null && 'connectionId' in args
              ? String(args.connectionId)
              : '';
          finish[id] = () =>
            resolve({ data: { status: 'added', holdings: 'stored' } });
        }),
    });
    renderSection();
    await screen.findByText('Fixture Credit Union');
    await userEvent.click(await addButton());
    await userEvent.click(
      await row('Fixture Credit Union').findByRole('button', {
        name: 'Add investments for Fixture Credit Union',
      }),
    );
    await act(async () => finish['conn-j']());
    await waitFor(() =>
      expect(
        row('Fixture Credit Union').getByRole('button', {
          name: 'Add investments for Fixture Credit Union',
        }),
      ).toBeEnabled(),
    );
    expect(
      row('Fixture Brokerage').getByRole('button', {
        name: 'Add investments for Fixture Brokerage',
      }),
    ).toBeDisabled();
    await act(async () => finish['conn-i']());
  });

  it('says when the bank has no investments to add', async () => {
    serve({
      'bank-connections-get': () => ({ data: [addable] }),
      'bank-connection-add-investments': () => ({
        error: 'plaid-product-not-supported',
      }),
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    await userEvent.click(await addButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'does not offer investments for this connection',
    );
  });

  it('offers no Add investments while the bank needs a new sign-in', async () => {
    serve({
      'bank-connections-get': () => ({
        data: [
          {
            ...addable,
            health: {
              ...addable.health,
              state: 'action_needed',
              action: 'reauthorize',
            },
          },
        ],
      }),
    });
    renderSection();
    await screen.findByText('Fixture Brokerage');
    expect(
      screen.queryByRole('button', { name: /^Add investments/ }),
    ).toBeNull();
  });
});

describe('investment accounts without holdings', () => {
  function investmentAccount(
    id: string,
    name: string,
    holdings: 'tracked' | 'missing',
  ) {
    return {
      id,
      name,
      type: 'investment' as const,
      currency: { code: 'USD', scale: 2 },
      actualFileId: null,
      actualAccountId: null,
      importStartDate: null,
      connections: [{ provider: 'plaid', connectionId: 'conn-i' }],
      holdings,
      collections: [],
    };
  }
  it('reads the accounts again once investments are added, so no stale note shows', async () => {
    let added = false;
    serve({
      'bank-connections-get': () => ({
        data: [
          {
            ...connection('conn-i', 'Fixture Brokerage', {}),
            investments: added ? 'collected' : 'can_add',
          },
        ],
      }),
      'bank-connection-add-investments': () => {
        added = true;
        return { data: { status: 'added' } };
      },
      'financial-accounts-get': () => ({
        data: [
          investmentAccount(
            'fa-1',
            'Fixture IRA',
            added ? 'tracked' : 'missing',
          ),
        ],
      }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: /Accounts · / }),
    );
    const ira = await screen.findByRole('listitem', { name: 'Fixture IRA' });
    expect(
      within(ira).getByText(/Add investments to bring them in/),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole('button', {
        name: 'Add investments for Fixture Brokerage',
      }),
    );
    await waitFor(() => expect(within(ira).queryByText(/Holdings/)).toBeNull());
  });

  it.each([
    ['collected', "Holdings don't come through this connection"],
    [
      'can_add',
      'Holdings are not collected yet. Add investments to bring them in.',
    ],
  ] as const)(
    'says why an account has no holdings when the connection investments are %s',
    async (investments, note) => {
      serve({
        'bank-connections-get': () => ({
          data: [
            { ...connection('conn-i', 'Fixture Brokerage', {}), investments },
          ],
        }),
        'financial-accounts-get': () => ({
          data: [
            investmentAccount('fa-1', 'Fixture IRA', 'missing'),
            investmentAccount('fa-2', 'Fixture brokerage', 'tracked'),
          ],
        }),
      });
      renderSection();
      await userEvent.click(
        await screen.findByRole('button', { name: /Accounts · / }),
      );
      const ira = await screen.findByRole('listitem', { name: 'Fixture IRA' });
      expect(within(ira).getByText(note)).toBeVisible();
      const tracked = screen.getByRole('listitem', {
        name: 'Fixture brokerage',
      });
      expect(within(tracked).queryByText(/Holdings/)).toBeNull();
    },
  );
});

describe('bank account mapping', () => {
  function bankAccount(
    id: string,
    name: string,
    actualAccountId: string | null,
    connectionId = 'conn-a',
  ) {
    return {
      id,
      name,
      type: 'bank' as const,
      currency: { code: 'USD', scale: 2 },
      actualFileId: actualAccountId ? 'budget-1' : null,
      actualAccountId,
      importStartDate: null as string | null,
      connections: [{ provider: 'plaid', connectionId }],
      collections: [],
      looksLike: null as string | null,
    };
  }
  const budget = [
    { id: 'acct-old', name: 'Old card', offbudget: 0, closed: 1 },
    { id: 'acct-checking', name: 'Joint checking', offbudget: 0, closed: 0 },
    { id: 'acct-savings', name: 'Savings', offbudget: 0, closed: 0 },
  ];
  function serveMapping(
    accounts: ReturnType<typeof bankAccount>[],
    handlers: Record<string, Handler> = {},
  ) {
    budgetAccounts = budget;
    serve({
      'bank-connections-get': () => ({ data: [healthy] }),
      'financial-accounts-get': () => ({ data: accounts }),
      'financial-account-preview': () => ({ data: emptyPreview }),
      ...handlers,
    });
  }
  // A preview with nothing already in the account.
  const emptyPreview = {
    upserts: [],
    openings: [],
    deletions: [],
    transfers: [],
    walletRows: [],
    revision: 'r1',
    summary: { rows: 0, pending: 0, months: [], opening: null },
    overlaps: [],
    bankSync: false,
    already: [],
    alsoHere: [],
    ownRowsOutside: 0,
    balances: {
      bank: null,
      account: 0,
      adds: 0,
      follows: 0,
      amountsChanged: 0,
      pending: 0,
    },
    openingWaits: false,
    openingHere: false,
    openingHeld: false,
  };
  // Confirms the preview the last choice opened.
  async function importPreviewed() {
    const panel = await screen.findByRole('region', {
      name: 'Preview of this import',
    });
    await userEvent.click(
      within(panel).getByRole('button', { name: /^Import / }),
    );
  }
  function calls(name: string) {
    return vi
      .mocked(send)
      .mock.calls.filter(([called]) => called === name)
      .map(([, args]) => args);
  }
  async function openAccounts() {
    await userEvent.click(
      await screen.findByRole('button', { name: /Accounts · / }),
    );
  }
  async function choose(account: string, option: string) {
    const item = screen
      .getAllByRole('listitem')
      .find(element => element.getAttribute('aria-label') === account);
    if (!item) throw new Error(`No account ${account}`);
    await userEvent.click(within(item).getAllByRole('button')[0]);
    // The open menu comes last: another account's picker may show the
    // same name.
    const options = await screen.findAllByText(option);
    await userEvent.click(options[options.length - 1]);
  }

  it("shows how many of a connection's accounts go to this budget, and which share one", async () => {
    serveMapping([
      bankAccount('fa-1', 'Fixture checking', 'acct-checking'),
      bankAccount('fa-2', 'Fixture partner checking', 'acct-checking'),
      bankAccount('fa-3', 'Fixture card', null),
      bankAccount('fa-4', 'Other bank account', null, 'conn-other'),
    ]);
    renderSection();
    expect(
      await screen.findByRole('button', {
        name: 'Accounts · 2 of 3 in this budget',
      }),
    ).toHaveAttribute('aria-expanded', 'false');
    await openAccounts();
    const list = screen.getByRole('list', {
      name: 'Accounts from Fixture Credit Union',
    });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map(item => item.getAttribute('aria-label')),
    ).toEqual(['Fixture checking', 'Fixture partner checking', 'Fixture card']);
    expect(
      screen.getByText(
        /Shares its budget account with Fixture partner checking \(Fixture Credit Union\)/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/gets a Starting Balance/)).toBeInTheDocument();
  });

  it('does not count an account mapped to a closed budget account as in this budget', async () => {
    serveMapping([
      bankAccount('fa-1', 'Fixture checking', 'acct-checking'),
      bankAccount('fa-2', 'Fixture old card', 'acct-old'),
    ]);
    renderSection();
    expect(
      await screen.findByRole('button', {
        name: 'Accounts · 1 of 2 in this budget',
      }),
    ).toBeVisible();
  });

  it('sends a bank account to an existing budget account, keeping the start date', async () => {
    serveMapping([bankAccount('fa-3', 'Fixture card', null)], {
      'financial-account-map': () => ({ data: {} }),
    });
    renderSection();
    await openAccounts();
    const date = screen.getByLabelText('Import transactions from');
    await userEvent.clear(date);
    await userEvent.type(date, '2026-11-01');
    await choose('Fixture card', 'Savings');
    await importPreviewed();
    await waitFor(() =>
      expect(calls('financial-account-map')).toEqual([
        {
          id: 'fa-3',
          actualAccountId: 'acct-savings',
          importStartDate: '2026-11-01',
          previewRevision: 'r1',
        },
      ]),
    );
    expect(calls('financial-account-unmap')).toEqual([]);
  });

  it('moves a bank account to another budget account in one request', async () => {
    serveMapping([bankAccount('fa-1', 'Fixture checking', 'acct-checking')], {
      'financial-account-unmap': () => ({ data: {} }),
      'financial-account-map': () => ({ data: {} }),
    });
    renderSection();
    await openAccounts();
    await choose('Fixture checking', 'Savings');
    await importPreviewed();
    await waitFor(() =>
      expect(calls('financial-account-map')).toEqual([
        expect.objectContaining({
          id: 'fa-1',
          actualAccountId: 'acct-savings',
          moveFrom: 'acct-checking',
        }),
      ]),
    );
    expect(calls('financial-account-unmap')).toEqual([]);
  });

  it('stops importing a bank account without mapping it anywhere', async () => {
    serveMapping([bankAccount('fa-1', 'Fixture checking', 'acct-checking')], {
      'financial-account-unmap': () => ({ data: {} }),
    });
    renderSection();
    await openAccounts();
    await choose('Fixture checking', "Don't import");
    await waitFor(() =>
      expect(calls('financial-account-unmap')).toEqual([{ id: 'fa-1' }]),
    );
    expect(calls('financial-account-map')).toEqual([]);
  });

  it('creates a new budget account named after the bank account', async () => {
    serveMapping([bankAccount('fa-3', 'Fixture card', null)], {
      'financial-account-map-new': () => ({ data: {} }),
    });
    renderSection();
    await openAccounts();
    await choose('Fixture card', 'New account: Fixture card');
    await importPreviewed();
    await waitFor(() =>
      expect(calls('financial-account-map-new')).toEqual([
        // A start date by default, never all history by accident.
        {
          id: 'fa-3',
          name: 'Fixture card',
          importStartDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          previewRevision: 'r1',
        },
      ]),
    );
  });

  it('explains a refused change on its bank account', async () => {
    serveMapping([bankAccount('fa-3', 'Fixture card', null)], {
      'financial-account-map': () => ({ error: 'account-closed' }),
    });
    renderSection();
    await openAccounts();
    await choose('Fixture card', 'Savings');
    await importPreviewed();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That budget account is closed. Choose another.',
    );
  });

  it('shows no accounts when the budget cannot map them', async () => {
    serveMapping([], {
      'financial-accounts-get': () => ({ error: 'financial-not-configured' }),
    });
    renderSection();
    expect(await screen.findByText('Fixture Credit Union')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Accounts · / }),
    ).not.toBeInTheDocument();
  });

  it('opens the accounts of a bank just connected', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serveMapping([bankAccount('fa-3', 'Fixture card', null)], {
      'bank-connection-link': () => started,
      'bank-connection-link-complete': () => ({
        data: { connectionId: 'conn-a' },
      }),
    });
    renderSection();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    await poll();
    expect(
      await screen.findByRole('button', { name: /Accounts · / }),
    ).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByRole('list', { name: 'Accounts from Fixture Credit Union' }),
    ).toBeInTheDocument();
  });

  it('applies a new start date on a mapped account only when asked, and says what it will do', async () => {
    serveMapping(
      [
        {
          ...bankAccount('fa-1', 'Fixture checking', 'acct-checking'),
          importStartDate: '2026-10-01',
        },
      ],
      { 'financial-account-map': () => ({ data: {} }) },
    );
    renderSection();
    await openAccounts();
    const date = screen.getByLabelText('Import transactions from');
    await userEvent.clear(date);
    await userEvent.tab();
    // An emptied date is no choice at all: nothing is saved or offered.
    expect(calls('financial-account-map')).toEqual([]);
    expect(screen.queryByRole('button', { name: /^Import / })).toBeNull();
    await userEvent.click(
      screen.getByRole('checkbox', { name: 'All history' }),
    );
    expect(
      screen.getByRole('button', { name: 'Import all history' }),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole('checkbox', { name: 'All history' }),
    );
    await userEvent.type(date, '2026-11-01');
    await userEvent.click(
      screen.getByRole('button', { name: 'Import from 2026-11-01' }),
    );
    await waitFor(() =>
      expect(calls('financial-account-map')).toEqual([
        {
          id: 'fa-1',
          actualAccountId: 'acct-checking',
          importStartDate: '2026-11-01',
        },
      ]),
    );
    expect(calls('financial-account-unmap')).toEqual([]);
  });

  it('imports all history only when it is ticked, never from an empty date', async () => {
    serveMapping([bankAccount('fa-3', 'Fixture card', null)], {
      'financial-account-map': () => ({ data: {} }),
    });
    renderSection();
    await openAccounts();
    await userEvent.clear(screen.getByLabelText('Import transactions from'));
    await choose('Fixture card', 'Savings');
    expect(
      screen.getByText('Choose a start date, or tick All history.'),
    ).toBeVisible();
    expect(calls('financial-account-map')).toEqual([]);
    await userEvent.click(
      screen.getByRole('checkbox', { name: 'All history' }),
    );
    await choose('Fixture card', 'Savings');
    await importPreviewed();
    await waitFor(() =>
      expect(calls('financial-account-map')).toEqual([
        {
          id: 'fa-3',
          actualAccountId: 'acct-savings',
          importStartDate: null,
          previewRevision: 'r1',
        },
      ]),
    );
  });

  it('keeps the mapping and frees the row when the new account request throws', async () => {
    serveMapping(
      [
        {
          ...bankAccount('fa-1', 'Fixture checking', 'acct-checking'),
          importStartDate: '2026-10-01',
        },
      ],
      {
        'financial-account-unmap': () => ({ data: {} }),
        'financial-account-map-new': () => Promise.reject(new Error('boom')),
        'financial-account-map': () => ({ data: {} }),
      },
    );
    renderSection();
    await openAccounts();
    await choose('Fixture checking', 'New account: Fixture checking');
    await importPreviewed();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That change could not be saved',
    );
    // The move is one request, which puts the mapping back itself.
    expect(calls('financial-account-map-new')).toEqual([
      expect.objectContaining({ id: 'fa-1', moveFrom: 'acct-checking' }),
    ]);
    expect(calls('financial-account-unmap')).toEqual([]);
    expect(calls('financial-account-map')).toEqual([]);
    expect(screen.queryByText('Saving…')).toBeNull();
  });

  it('keeps the previous mapping when a move is refused', async () => {
    serveMapping(
      [
        {
          ...bankAccount('fa-1', 'Fixture checking', 'acct-checking'),
          importStartDate: '2026-10-01',
        },
      ],
      {
        'financial-account-unmap': () => ({ data: {} }),
        'financial-account-map': args =>
          (args as { actualAccountId: string }).actualAccountId ===
          'acct-savings'
            ? { error: 'account-closed' }
            : { data: {} },
      },
    );
    renderSection();
    await openAccounts();
    await choose('Fixture checking', 'Savings');
    await importPreviewed();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That budget account is closed',
    );
    expect(calls('financial-account-map')).toEqual([
      expect.objectContaining({
        actualAccountId: 'acct-savings',
        moveFrom: 'acct-checking',
      }),
    ]);
    expect(calls('financial-account-unmap')).toEqual([]);
  });

  it('says so when another device changed the mapping first', async () => {
    serveMapping([bankAccount('fa-1', 'Fixture checking', 'acct-checking')], {
      'financial-account-map': () => ({ error: 'financial-mapping-changed' }),
    });
    renderSection();
    await openAccounts();
    await choose('Fixture checking', 'Savings');
    await importPreviewed();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'changed somewhere else',
    );
  });

  it('says which mapped account a bank account linked again is, before anything is chosen', async () => {
    serveMapping([
      bankAccount('fa-1', 'Fixture checking', 'acct-checking', 'conn-old'),
      {
        ...bankAccount('fa-2', 'Fixture checking', null),
        looksLike: 'fa-1',
      },
      bankAccount('fa-3', 'Fixture card', null),
    ]);
    renderSection();
    await openAccounts();
    const items = screen
      .getAllByRole('listitem')
      .filter(item => item.getAttribute('aria-label') === 'Fixture checking');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent(
      'This looks like Fixture checking, linked before and already importing into Joint checking.',
    );
    // Until replacing a link lands, the way out for the same account.
    expect(items[0]).toHaveTextContent(
      "Replacing a linked bank is coming; for now, keep the old link and don't import this one if it's the same account.",
    );
    const card = screen
      .getAllByRole('listitem')
      .find(item => item.getAttribute('aria-label') === 'Fixture card');
    expect(card).not.toHaveTextContent('looks like');
  });

  it('says why the server refuses to import a bank account linked again', async () => {
    serveMapping([bankAccount('fa-2', 'Fixture checking', null)], {
      'financial-account-preview': () => ({
        error: 'financial-account-looks-mapped',
      }),
    });
    renderSection();
    await openAccounts();
    await choose('Fixture checking', 'Savings');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'already importing into this budget',
    );
    expect(calls('financial-account-map')).toEqual([]);
  });

  it('imports a lookalike once the owner says it is a different account', async () => {
    serveMapping(
      [
        bankAccount('fa-1', 'Fixture checking', 'acct-checking', 'conn-old'),
        { ...bankAccount('fa-2', 'Fixture checking', null), looksLike: 'fa-1' },
      ],
      {
        'financial-account-preview': args =>
          (args as { confirmDistinct?: string }).confirmDistinct === 'fa-1'
            ? { data: emptyPreview }
            : { error: 'financial-account-looks-mapped' },
      },
    );
    renderSection();
    await openAccounts();
    const item = screen
      .getAllByRole('listitem')
      .find(
        element => element.getAttribute('aria-label') === 'Fixture checking',
      );
    if (!item) throw new Error('No account');
    await userEvent.click(
      within(item).getByRole('button', { name: 'This is a different account' }),
    );
    expect(item).toHaveTextContent('Marked as a different account');
    await choose('Fixture checking', 'Savings');
    await importPreviewed();
    await waitFor(() =>
      expect(calls('financial-account-map')).toEqual([
        expect.objectContaining({
          id: 'fa-2',
          actualAccountId: 'acct-savings',
          confirmDistinct: 'fa-1',
        }),
      ]),
    );
    expect(calls('financial-account-preview')).toEqual([
      expect.objectContaining({ id: 'fa-2', confirmDistinct: 'fa-1' }),
    ]);
  });

  it('says to look again when the account it looks like changed', async () => {
    serveMapping(
      [
        bankAccount('fa-1', 'Fixture checking', 'acct-checking', 'conn-old'),
        { ...bankAccount('fa-2', 'Fixture checking', null), looksLike: 'fa-1' },
      ],
      {
        'financial-account-preview': () => ({
          error: 'financial-distinct-changed',
        }),
      },
    );
    renderSection();
    await openAccounts();
    const item = screen
      .getAllByRole('listitem')
      .find(
        element => element.getAttribute('aria-label') === 'Fixture checking',
      );
    if (!item) throw new Error('No account');
    await userEvent.click(
      within(item).getByRole('button', { name: 'This is a different account' }),
    );
    await choose('Fixture checking', 'Savings');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'now looks like a different account',
    );
    expect(calls('financial-account-map')).toEqual([]);
  });

  describe('the preview before an import', () => {
    function planned(id: string, date: string, amount: number) {
      return {
        account: 'acct-savings',
        date,
        amount,
        imported_id: `big-money:${id}`,
        imported_payee: `Bank ${id}`,
        pending: false,
      };
    }
    function yours(
      id: string,
      date: string,
      amount: number,
      importedId: string | null = 'ofx-1',
      split = false,
    ) {
      return { id, date, amount, payee: `Yours ${id}`, importedId, split };
    }
    const overlaps = [
      {
        kind: 'adopt',
        transaction: planned('a', '2026-11-06', -4500),
        rows: [yours('row-a', '2026-11-05', -4500)],
      },
      {
        kind: 'choose',
        transaction: planned('b', '2026-11-12', -800),
        rows: [
          yours('row-b1', '2026-11-11', -800),
          yours('row-b2', '2026-11-13', -800, 'ofx-2'),
        ],
      },
      {
        kind: 'merges',
        transaction: planned('c', '2026-11-20', -556),
        rows: [yours('row-c', '2026-11-20', -556, null, true)],
      },
    ];
    const withOverlaps = {
      ...emptyPreview,
      revision: 'r2',
      summary: {
        rows: 3,
        pending: 1,
        months: [{ month: '2026-11', rows: 3, inflow: 0, outflow: -5856 }],
        opening: 120000,
      },
      overlaps,
      // The bank's balance is the opening plus its rows.
      balances: {
        bank: 114144,
        account: -6656,
        adds: -5856,
        follows: 0,
        amountsChanged: 0,
        pending: 0,
      },
    };
    function serveOne(
      preview: unknown,
      handlers: Record<string, Handler> = {},
      account = bankAccount('fa-3', 'Fixture card', null),
    ) {
      serveMapping([account], {
        'financial-account-preview': () => ({ data: preview }),
        'financial-account-map': () => ({ data: {} }),
        ...handlers,
      });
    }
    function panel() {
      return screen.findByRole('region', { name: 'Preview of this import' });
    }

    it('saves nothing until the preview is confirmed, and nothing when it is cancelled', async () => {
      serveOne(withOverlaps);
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      const shown = await panel();
      expect(calls('financial-account-preview')).toEqual([
        {
          id: 'fa-3',
          actualAccountId: 'acct-savings',
          importStartDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        },
      ]);
      expect(within(shown).getByText(/3 transactions from/)).toBeVisible();
      // A choice still open leaves rows of the user's own, so the starting
      // balance stays theirs and the screen shows the balances instead.
      expect(within(shown).queryByText(/Starting balance/)).toBeNull();
      expect(within(shown).getByText('+1,141.44')).toBeVisible();
      await userEvent.click(
        within(shown).getByRole('button', { name: 'Cancel' }),
      );
      expect(
        screen.queryByRole('region', { name: 'Preview of this import' }),
      ).toBeNull();
      expect(calls('financial-account-map')).toEqual([]);
    });

    it("states the starting balance only while nothing of the user's own would stay", async () => {
      serveOne({
        ...emptyPreview,
        revision: 'r3',
        summary: {
          rows: 1,
          pending: 0,
          months: [{ month: '2026-11', rows: 1, inflow: 0, outflow: -4500 }],
          opening: 154500,
        },
        overlaps: [overlaps[0]],
        balances: {
          bank: 150000,
          account: -4500,
          adds: -4500,
          follows: 0,
          amountsChanged: 0,
          pending: 0,
        },
      });
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      const shown = await panel();
      // The unique pair is kept, so the account holds only the bank's rows.
      expect(within(shown).getByText(/Starting balance/)).toBeVisible();
      expect(within(shown).getByText('+1,545.00')).toBeVisible();
      await userEvent.click(within(shown).getByRole('checkbox'));
      // Letting it go leaves the user's row, and the bank's is added beside.
      expect(within(shown).queryByText(/Starting balance/)).toBeNull();
      const figures = within(shown).getByRole('group', { name: 'Balances' });
      expect(figures).toHaveTextContent("The bank's balance+1,500.00");
      expect(figures).toHaveTextContent('This account after import−90.00');
      expect(figures).toHaveTextContent('Difference−1,590.00');
      expect(
        within(shown).getByText(
          'Transactions of your own stay in this account, so its starting balance stays yours.',
        ),
      ).toBeVisible();
      await userEvent.click(within(shown).getByRole('checkbox'));
      expect(within(shown).getByText('+1,545.00')).toBeVisible();
    });

    it('on a move, says where the transactions already in the budget stay, and which of yours meet them', async () => {
      serveOne(
        {
          ...emptyPreview,
          revision: 'r4',
          summary: {
            rows: 1,
            pending: 0,
            months: [{ month: '2026-12', rows: 1, inflow: 125, outflow: 0 }],
            opening: null,
          },
          already: [{ account: 'acct-checking', name: 'Checking', rows: 3 }],
          alsoHere: [
            {
              transaction: planned('s1', '2026-10-20', 50000),
              account: 'acct-checking',
              name: 'Checking',
              rows: [yours('row-s', '2026-10-21', 50000)],
            },
          ],
          ownRowsOutside: 1,
          balances: {
            bank: 500000,
            account: 50000,
            adds: 125,
            follows: 0,
            amountsChanged: 0,
            pending: 0,
          },
        },
        {},
        bankAccount('fa-3', 'Fixture card', 'acct-checking'),
      );
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      const shown = await panel();
      expect(within(shown).getByText(/1 transactions? from/)).toBeVisible();
      expect(
        within(shown).getByText(
          '3 transactions stay in Checking, where they are.',
        ),
      ).toBeVisible();
      const note = within(shown).getByRole('list', {
        name: "Yours here, with the bank's copy in another account",
      });
      expect(note).toHaveTextContent('Yours row-s');
      expect(note).toHaveTextContent('in Checking');
      expect(within(shown).queryByText(/Starting balance/)).toBeNull();
      const figures = within(shown).getByRole('group', { name: 'Balances' });
      expect(figures).toHaveTextContent('This account after import+501.25');
      expect(figures).toHaveTextContent('Difference−4,498.75');
    });

    it('states the opening with a merge, says when it waits for another device, and keeps pending apart', async () => {
      const merging = {
        ...emptyPreview,
        revision: 'r5',
        summary: {
          rows: 1,
          pending: 0,
          months: [{ month: '2026-11', rows: 1, inflow: 0, outflow: -556 }],
          opening: 100556,
        },
        overlaps: [overlaps[2]],
        balances: {
          bank: 100000,
          account: -556,
          adds: -556,
          follows: 0,
          amountsChanged: 0,
          pending: -1200,
        },
      };
      serveOne(merging);
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      let shown = await panel();
      // The sync writes it in the run that merges the hand-entered row.
      expect(within(shown).getByText('+1,005.56')).toBeVisible();
      expect(within(shown).queryByText(/second bank sync/)).toBeNull();
      await userEvent.click(
        within(shown).getByRole('button', { name: 'Cancel' }),
      );

      serveOne({ ...merging, revision: 'r6', openingWaits: true });
      await choose('Fixture card', 'Savings');
      shown = await panel();
      expect(within(shown).queryByText(/Starting balance/)).toBeNull();
      expect(
        within(shown).getByText(
          'The Starting Balance waits until this device has the transactions another device imported.',
        ),
      ).toBeVisible();
      const figures = within(shown).getByRole('group', { name: 'Balances' });
      expect(figures).toHaveTextContent('Pending, in neither−12.00');
    });

    it('says the opening may wait when another bank account fills the same one', async () => {
      const opening = {
        ...emptyPreview,
        revision: 'r8',
        summary: { ...emptyPreview.summary, opening: 250000 },
      };
      serveMapping(
        [
          bankAccount('fa-3', 'Fixture card', null),
          bankAccount('fa-4', 'Fixture savings', 'acct-savings'),
        ],
        {
          'financial-account-preview': () => ({ data: opening }),
          'financial-account-map': () => ({ data: {} }),
        },
      );
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      const shown = await panel();
      expect(within(shown).getByText('+2,500.00')).toBeVisible();
      expect(
        within(shown).getByText(
          'This account is also filled from Fixture savings (Fixture Credit Union). If another device imported those transactions, the Starting Balance waits until this device has them.',
        ),
      ).toBeVisible();
    });

    it('says no wait for a Starting Balance already in the account, though another bank account fills it', async () => {
      serveMapping(
        [
          bankAccount('fa-3', 'Fixture card', null),
          bankAccount('fa-4', 'Fixture savings', 'acct-savings'),
        ],
        {
          'financial-account-preview': () => ({
            data: {
              ...emptyPreview,
              revision: 'r15',
              summary: { ...emptyPreview.summary, opening: 250000 },
              openingHere: true,
            },
          }),
        },
      );
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      const shown = await panel();
      expect(within(shown).getByText('+2,500.00')).toBeVisible();
      expect(within(shown).queryByText(/also filled from/)).toBeNull();
    });

    it('with another bank account filling it, says a Starting Balance may come and shows no difference', async () => {
      serveMapping(
        [
          bankAccount('fa-3', 'Fixture card', null),
          bankAccount('fa-4', 'Fixture savings', 'acct-savings'),
        ],
        {
          'financial-account-preview': () => ({
            data: {
              ...emptyPreview,
              revision: 'r11',
              summary: { ...emptyPreview.summary, opening: 250000 },
              ownRowsOutside: 1,
              balances: { ...emptyPreview.balances, bank: 250000 },
            },
          }),
        },
      );
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      const shown = await panel();
      expect(within(shown).queryByText(/Starting balance/)).toBeNull();
      expect(
        within(shown).getByText(
          'This account is also filled from Fixture savings (Fixture Credit Union). If their bank transactions take the place of every transaction of yours here, the sync adds a Starting Balance too.',
        ),
      ).toBeVisible();
      // The account holds the other bank account's rows too: no difference
      // against this bank's balance alone.
      const figures = within(shown).getByRole('group', { name: 'Balances' });
      expect(within(figures).queryByText('Difference')).toBeNull();
    });

    it('tells apart bank accounts of the same name by their bank', async () => {
      serve({
        'bank-connections-get': () => ({ data: [healthy, expired] }),
        'financial-accounts-get': () => ({
          data: [
            bankAccount('fa-3', 'Fixture card', null),
            bankAccount('fa-4', 'Checking', 'acct-savings'),
            bankAccount('fa-5', 'Checking', 'acct-savings', 'conn-b'),
          ],
        }),
        'financial-account-preview': () => ({
          data: {
            ...emptyPreview,
            revision: 'r12',
            summary: { ...emptyPreview.summary, opening: 250000 },
          },
        }),
      });
      budgetAccounts = budget;
      renderSection();
      await userEvent.click(
        (await screen.findAllByRole('button', { name: /Accounts · / }))[0],
      );
      await choose('Fixture card', 'Savings');
      const shown = await panel();
      expect(
        within(shown).getByText(
          /also filled from Checking \(Fixture Credit Union\), Checking \(Fixture Card Co\)\./,
        ),
      ).toBeVisible();
    });

    it('says a Starting Balance the sync holds stays at its amount', async () => {
      // Reconciled, or a split: the server gives the row's own amount.
      const held = {
        ...emptyPreview,
        revision: 'r16',
        summary: { ...emptyPreview.summary, opening: 1000 },
        openingHere: true,
        openingHeld: true,
        balances: { ...emptyPreview.balances, bank: 3000, account: 1000 },
      };
      serveOne(held);
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      let shown = await panel();
      expect(within(shown).getByText(/Starting balance/)).toHaveTextContent(
        'Starting balance +10.00',
      );
      // The account ends 20.00 off the bank: the figures say so.
      expect(
        within(shown).getByRole('group', { name: 'Balances' }),
      ).toHaveTextContent('Difference−20.00');
      const stays =
        'The Starting Balance already here is reconciled or split, so the sync leaves it at its amount.';
      expect(within(shown).getByText(stays)).toBeVisible();
      await userEvent.click(
        within(shown).getByRole('button', { name: 'Cancel' }),
      );

      serveOne({
        ...held,
        revision: 'r17',
        ownRowsOutside: 1,
        balances: { ...emptyPreview.balances, bank: 250000 },
      });
      await choose('Fixture card', 'Savings');
      shown = await panel();
      expect(
        within(shown).getByText(
          "Transactions of your own stay in this account. The bank's Starting Balance already here stays too, at its own amount: it is reconciled or split.",
        ),
      ).toBeVisible();
      expect(within(shown).queryByText(/the bank's figure/)).toBeNull();
    });

    it("keeps the bank's Starting Balance up to date when it is already here, though rows of the user's stay", async () => {
      serveOne({
        ...emptyPreview,
        revision: 'r13',
        summary: { ...emptyPreview.summary, opening: 250000 },
        ownRowsOutside: 1,
        openingHere: true,
        balances: { ...emptyPreview.balances, bank: 250000 },
      });
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      const shown = await panel();
      expect(
        within(shown).getByText(
          "Transactions of your own stay in this account. The bank's Starting Balance already here stays too, and the sync keeps it at the bank's figure.",
        ),
      ).toBeVisible();
      expect(
        within(shown).queryByText(/starting balance stays yours/),
      ).toBeNull();
    });

    it("says rows already here take the bank's amounts, with or without a starting balance", async () => {
      const following = {
        ...emptyPreview,
        revision: 'r9',
        summary: { ...emptyPreview.summary, opening: 250000 },
        balances: {
          ...emptyPreview.balances,
          follows: -150,
          amountsChanged: 2,
        },
      };
      serveOne(following);
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      let shown = await panel();
      expect(within(shown).getByText('+2,500.00')).toBeVisible();
      const line =
        "2 transactions already linked here change to the bank's amounts when it syncs.";
      expect(within(shown).getByText(line)).toBeVisible();
      await userEvent.click(
        within(shown).getByRole('button', { name: 'Cancel' }),
      );

      serveOne({ ...following, revision: 'r10', ownRowsOutside: 1 });
      await choose('Fixture card', 'Savings');
      shown = await panel();
      expect(within(shown).queryByText(/Starting balance/)).toBeNull();
      expect(within(shown).getByText(line)).toBeVisible();
      await userEvent.click(
        within(shown).getByRole('button', { name: 'Cancel' }),
      );

      serveOne({
        ...following,
        revision: 'r18',
        balances: {
          ...emptyPreview.balances,
          follows: -150,
          amountsChanged: 1,
        },
      });
      await choose('Fixture card', 'Savings');
      shown = await panel();
      expect(
        within(shown).getByText(
          "1 transaction already linked here changes to the bank's amounts when it syncs.",
        ),
      ).toBeVisible();
      await userEvent.click(
        within(shown).getByRole('button', { name: 'Cancel' }),
      );

      // A pending row that posts unchanged moves sides; its amount stays.
      serveOne({
        ...following,
        revision: 'r14',
        balances: {
          ...emptyPreview.balances,
          follows: -1200,
          amountsChanged: 0,
        },
      });
      await choose('Fixture card', 'Savings');
      shown = await panel();
      expect(within(shown).queryByText(/the bank's amounts/)).toBeNull();
    });

    it('says rows on another device are not in a new account', async () => {
      serveOne({
        ...emptyPreview,
        revision: 'r7',
        already: [{ account: null, name: null, rows: 2 }],
      });
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'New account: Fixture card');
      const shown = await panel();
      expect(
        within(shown).getByText(
          '2 transactions are already in this budget on another device.',
        ),
      ).toBeVisible();
      expect(within(shown).queryByText(/already in this account/)).toBeNull();
    });

    it('can be used from the keyboard and read aloud', async () => {
      let answer: (value: { data: unknown }) => void = () => undefined;
      serveOne(withOverlaps, {
        'financial-account-preview': () =>
          new Promise(resolve => {
            answer = resolve;
          }),
      });
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      const checking = await screen.findByText(
        'Checking what this would import…',
      );
      expect(checking).toHaveAttribute('role', 'status');
      answer({ data: withOverlaps });
      const shown = await panel();
      // The preview takes focus, and the start date waits until it closes.
      await waitFor(() => expect(shown).toHaveFocus());
      const card = screen
        .getAllByRole('listitem')
        .find(element => element.getAttribute('aria-label') === 'Fixture card');
      if (!card) throw new Error('No card row');
      expect(
        within(card).getByLabelText('Import transactions from'),
      ).toBeDisabled();
      // A disabled Import says why, without relying on the "?" mark.
      expect(
        within(shown).getByRole('button', { name: /^Import from/ }),
      ).toHaveAccessibleDescription(
        'Choose for each transaction marked "choose", then import.',
      );
      // Each overlap is read with its amount and outcome, not only its name.
      const rows = within(shown).getAllByRole('listitem');
      expect(rows[2]).not.toHaveAttribute('aria-label');
      expect(rows[2]).toHaveTextContent(/−5\.56.*Will merge into your split/);
      await userEvent.click(
        within(shown).getByRole('button', { name: 'Cancel' }),
      );
      // Focus goes back to the account's choice.
      await waitFor(() =>
        expect(within(card).getAllByRole('button')[0]).toHaveFocus(),
      );
      expect(
        within(card).getByLabelText('Import transactions from'),
      ).toBeEnabled();
    });

    it.each([
      ['kept', false, ['row-a', 'row-b2']],
      ['let go', true, ['row-b2']],
    ])(
      'waits for a choice, then sends the rows to keep (the unique pair %s)',
      async (_case, letGo, kept) => {
        serveOne(withOverlaps);
        renderSection();
        await openAccounts();
        await choose('Fixture card', 'Savings');
        const shown = await panel();
        const importButton = within(shown).getByRole('button', {
          name: /^Import from/,
        });
        // A pair with two candidates waits for the person.
        expect(importButton).toBeDisabled();
        expect(within(shown).getByText('? choose')).toBeVisible();
        expect(
          within(shown).getByText('Will merge into your split.'),
        ).toBeVisible();
        const rows = within(shown).getAllByRole('listitem');
        await userEvent.click(within(rows[1]).getAllByRole('radio')[1]);
        if (letGo) {
          await userEvent.click(within(rows[0]).getByRole('checkbox'));
        }
        expect(importButton).toBeEnabled();
        await userEvent.click(importButton);
        await waitFor(() =>
          expect(calls('financial-account-map')).toEqual([
            expect.objectContaining({
              actualAccountId: 'acct-savings',
              previewRevision: 'r2',
              adopt: kept.map(rowId => ({
                importedId: rowId === 'row-a' ? 'big-money:a' : 'big-money:b',
                rowId,
              })),
            }),
          ]),
        );
      },
    );

    it('starts after the transactions already there, and previews again', async () => {
      serveOne(withOverlaps);
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      await userEvent.click(
        within(await panel()).getByRole('button', {
          name: 'Start after them (2026-11-21)',
        }),
      );
      await waitFor(() =>
        expect(
          calls('financial-account-preview').map(
            args => (args as { importStartDate: string }).importStartDate,
          ),
        ).toEqual([expect.any(String), '2026-11-21']),
      );
      expect(screen.getByLabelText('Import transactions from')).toHaveValue(
        '2026-11-21',
      );
      expect(calls('financial-account-map')).toEqual([]);
    });

    it('previews an earlier start date, but saves a later one at once', async () => {
      serveOne(
        emptyPreview,
        {},
        {
          ...bankAccount('fa-1', 'Fixture checking', 'acct-checking'),
          importStartDate: '2026-10-01',
        },
      );
      renderSection();
      await openAccounts();
      const date = screen.getByLabelText('Import transactions from');
      await userEvent.clear(date);
      await userEvent.type(date, '2026-09-01');
      await userEvent.click(
        screen.getByRole('button', { name: 'Import from 2026-09-01' }),
      );
      await panel();
      expect(calls('financial-account-map')).toEqual([]);
      await userEvent.click(
        within(await panel()).getByRole('button', { name: 'Cancel' }),
      );
      await userEvent.clear(date);
      await userEvent.type(date, '2026-10-15');
      await userEvent.click(
        screen.getByRole('button', { name: 'Import from 2026-10-15' }),
      );
      await waitFor(() =>
        expect(calls('financial-account-map')).toEqual([
          {
            id: 'fa-1',
            actualAccountId: 'acct-checking',
            importStartDate: '2026-10-15',
          },
        ]),
      );
      expect(calls('financial-account-preview')).toHaveLength(1);
    });

    it("explains every held reason, and says to turn off Actual's bank sync first", async () => {
      serveOne({
        ...emptyPreview,
        bankSync: true,
        overlaps: [
          {
            kind: 'held',
            reasons: ['actual-bank-sync', 'reconciled'],
            transaction: planned('a', '2026-11-06', -4500),
            rows: [yours('row-a', '2026-11-05', -4500, 'simplefin-1')],
          },
          {
            kind: 'held',
            reasons: ['reconciled'],
            transaction: planned('d', '2026-11-08', -999),
            rows: [yours('row-d', '2026-11-08', -999, null)],
          },
          {
            kind: 'held',
            reasons: ['transfer', 'split'],
            transaction: planned('e', '2026-11-09', -300),
            rows: [yours('row-e', '2026-11-09', -300)],
          },
        ],
      });
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      const shown = await panel();
      expect(within(shown).getByRole('note')).toHaveTextContent(
        "uses Actual's own bank sync",
      );
      expect(within(shown).getByRole('note')).toHaveTextContent(
        'Unlink account',
      );
      const rows = within(shown).getAllByRole('listitem');
      expect(rows[0]).toHaveTextContent(
        "Not kept (this account uses Actual's bank sync, yours is reconciled). The bank's transaction is added beside yours.",
      );
      expect(rows[1]).toHaveTextContent(
        "Left out: Actual's import skips a transaction that matches a reconciled one",
      );
      expect(rows[2]).toHaveTextContent(
        'Not kept (yours is part of a transfer, yours is split).',
      );
      expect(within(shown).queryAllByRole('checkbox')).toEqual([]);
    });

    it("previews again when the bank's transactions changed since", async () => {
      let answer = 0;
      serveOne(withOverlaps, {
        'financial-account-map': () =>
          answer++ === 0
            ? { error: 'financial-preview-changed' }
            : { data: {} },
      });
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      const first = await panel();
      await userEvent.click(within(first).getAllByRole('radio')[0]);
      await userEvent.click(
        within(first).getByRole('button', { name: /^Import from/ }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        "The bank's transactions changed since this preview",
      );
      await waitFor(() =>
        expect(calls('financial-account-preview')).toHaveLength(2),
      );
      expect(await panel()).toBeVisible();
    });

    it('says when the import could not be cancelled after keeping failed', async () => {
      serveOne(emptyPreview, {
        'financial-account-map': () => ({
          error: 'financial-adoption-not-undone',
        }),
      });
      renderSection();
      await openAccounts();
      await choose('Fixture card', 'Savings');
      await importPreviewed();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'the import could not be cancelled',
      );
    });
  });

  it('reloads the accounts when a connection refreshes', async () => {
    let refreshed = false;
    serveMapping([], {
      'bank-connections-get': () => ({
        data: [
          refreshed
            ? connection('conn-a', 'Fixture Credit Union', {
                lastSuccessAt: new Date().toISOString(),
              })
            : healthy,
        ],
      }),
      'bank-connection-refresh': () => {
        refreshed = true;
        return { data: {} };
      },
    });
    renderSection();
    expect(
      await screen.findByRole('button', { name: /Accounts · 0 of 0/ }),
    ).toBeVisible();
    const before = calls('financial-accounts-get').length;
    await userEvent.click(screen.getByRole('button', { name: 'Refresh now' }));
    await waitFor(() =>
      expect(calls('financial-accounts-get').length).toBeGreaterThan(before),
    );
  });
});

describe('when each account was last collected', () => {
  function bankAccount(
    id: string,
    name: string,
    collection: { seenAt: string | null; missing: boolean },
    // The same account through another connection, listed under that one.
    elsewhere?: { seenAt: string | null; missing: boolean },
  ) {
    return {
      id,
      name,
      type: 'bank' as const,
      currency: { code: 'USD', scale: 2 },
      actualFileId: null,
      actualAccountId: null,
      importStartDate: null,
      connections: [
        { provider: 'plaid', connectionId: 'conn-a' },
        ...(elsewhere ? [{ provider: 'plaid', connectionId: 'conn-b' }] : []),
      ],
      holdings: null,
      collections: [
        { provider: 'plaid', connectionId: 'conn-a', ...collection },
        ...(elsewhere
          ? [{ provider: 'plaid', connectionId: 'conn-b', ...elsewhere }]
          : []),
      ],
    };
  }
  function ago(ms: number) {
    return new Date(Date.now() - ms).toISOString();
  }

  it("shows each account's last collection, and calls out one the last refresh left out", async () => {
    serve({
      'bank-connections-get': () => ({
        data: [connection('conn-a', 'Fixture Bank', {})],
      }),
      'financial-accounts-get': () => ({
        data: [
          bankAccount('fa-1', 'Fixture checking', {
            seenAt: ago(2 * 3_600_000),
            missing: false,
          }),
          bankAccount('fa-2', 'Fixture savings', {
            seenAt: ago(3 * 86_400_000),
            missing: true,
          }),
          bankAccount('fa-3', 'Fixture old card', {
            seenAt: null,
            missing: false,
          }),
        ],
      }),
    });
    renderSection();
    const summary = await screen.findByRole('button', {
      name: /Accounts · .*1 not in the last refresh/,
    });
    await userEvent.click(summary);
    const checking = await screen.findByRole('listitem', {
      name: 'Fixture checking',
    });
    expect(within(checking).getByText('updated 2h ago')).toBeVisible();
    const savings = screen.getByRole('listitem', { name: 'Fixture savings' });
    expect(
      within(savings).getByText('! not in the last refresh · last seen 3d ago'),
    ).toBeVisible();
    const old = screen.getByRole('listitem', { name: 'Fixture old card' });
    expect(within(old).queryByText(/updated|last seen/)).toBeNull();
  });

  it('says nothing about refreshes in the summary when every account came through', async () => {
    serve({
      'bank-connections-get': () => ({
        data: [connection('conn-a', 'Fixture Bank', {})],
      }),
      'financial-accounts-get': () => ({
        data: [
          bankAccount('fa-1', 'Fixture checking', {
            seenAt: ago(60_000 * 5),
            missing: false,
          }),
        ],
      }),
    });
    renderSection();
    const summary = await screen.findByRole('button', { name: /Accounts · / });
    expect(summary).not.toHaveTextContent(/refresh/);
    await userEvent.click(summary);
    const checking = await screen.findByRole('listitem', {
      name: 'Fixture checking',
    });
    expect(within(checking).getByText('updated 5m ago')).toBeVisible();
  });

  it("shows an account under each connection with that connection's own collection", async () => {
    serve({
      'bank-connections-get': () => ({
        data: [
          connection('conn-a', 'Fixture Bank', {}),
          connection('conn-b', 'Fixture Aggregator', {}),
        ],
      }),
      'financial-accounts-get': () => ({
        data: [
          bankAccount(
            'fa-1',
            'Fixture checking',
            { seenAt: ago(3 * 86_400_000), missing: true },
            { seenAt: ago(2 * 3_600_000), missing: false },
          ),
        ],
      }),
    });
    renderSection();
    const [underA, underB] = await screen.findAllByRole('button', {
      name: /Accounts · /,
    });
    expect(underA).toHaveTextContent('1 not in the last refresh');
    expect(underB).not.toHaveTextContent(/refresh/);
    await userEvent.click(underA);
    await userEvent.click(underB);
    const [listedA, listedB] = await screen.findAllByRole('listitem', {
      name: 'Fixture checking',
    });
    expect(
      within(listedA).getByText('! not in the last refresh · last seen 3d ago'),
    ).toBeVisible();
    expect(within(listedB).getByText('updated 2h ago')).toBeVisible();
  });
});
