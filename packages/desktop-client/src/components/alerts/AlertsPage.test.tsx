import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type { AlertEntity } from '@actual-app/core/types/models';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { AlertsPage } from './AlertsPage';
import { UnreadCount } from './UnreadCount';

// The inbox inside the real page and router. Only the budget's engine
// (`send`), which calls the server, is stood in for: by a small fake inbox
// that keeps read and dismissed as the server does.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const HOUR = 3_600_000;
function ago(ms: number) {
  return new Date(Date.now() - ms).toISOString();
}

function alert(
  id: string,
  payload: Partial<AlertEntity['payload']>,
  patch: Partial<AlertEntity> = {},
): AlertEntity {
  return {
    id,
    type: 'connection.attention',
    severity: 'action',
    state: 'open',
    payload: {
      provider: 'plaid',
      connectionId: `item-${id}`,
      institutionName: `Fixture ${id}`,
      state: 'action_needed',
      action: 'reauthorize',
      code: 'ITEM_LOGIN_REQUIRED',
      ...payload,
    },
    openedAt: ago(3 * HOUR),
    lastSeenAt: ago(HOUR),
    changedAt: ago(3 * HOUR),
    resolvedAt: null,
    isRead: false,
    isDismissed: false,
    ...patch,
  };
}

type Reply = { data: unknown } | { error: string };
let alerts: AlertEntity[];
let getReply: (() => Reply) | null;
let calls: Array<[string, unknown]>;

function serve() {
  vi.mocked(send).mockImplementation((async (name: string, args: unknown) => {
    calls.push([name, args]);
    if (name === 'alerts-get') {
      if (getReply) return getReply();
      const open = alerts.filter(a => a.state === 'open');
      return {
        data: {
          enabled: true,
          alerts,
          unread: open.filter(a => !a.isRead && !a.isDismissed).length,
        },
      };
    }
    if (name === 'alerts-mark-read' || name === 'alerts-dismiss') {
      const { ids } = args as { ids: string[] };
      const field = name === 'alerts-mark-read' ? 'isRead' : 'isDismissed';
      alerts = alerts.map(a =>
        ids.includes(a.id) ? { ...a, [field]: true } : a,
      );
      return { data: { updated: ids.length } };
    }
    throw new Error(`unexpected ${name}`);
  }) as unknown as typeof send);
}

function Landed() {
  return <p data-testid="landed">{useLocation().pathname}</p>;
}

function renderPage() {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={['/inbox']}>
        <Routes>
          <Route
            path="/inbox"
            element={
              <>
                <span data-testid="count">
                  <UnreadCount />
                </span>
                <AlertsPage />
              </>
            }
          />
          <Route path="/bank-sync" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

async function rowIn(listName: string, title: string) {
  const list = await screen.findByRole('list', { name: listName });
  return within(list).getByRole('listitem', { name: title });
}

beforeEach(() => {
  vi.mocked(send).mockReset();
  alerts = [];
  getReply = null;
  calls = [];
  serve();
});

describe('AlertsPage', () => {
  it.each([
    {
      name: 'an expired login',
      payload: {},
      status: '! login expired',
      hint: 'Sign in to this bank again to resume collecting.',
    },
    {
      name: 'a login that expires soon, still collecting',
      payload: {
        state: 'healthy',
        action: 'reauthorize_soon',
        code: 'PROVIDER_ATTENTION',
      },
      status: '! login expires soon',
      hint: 'The bank login expires soon. Sign in again to keep collecting.',
    },
    {
      name: 'a connection gone stale',
      payload: { state: 'stale', action: null, code: 'STALE' },
      status: '! stale',
      hint: 'This has not refreshed for a while. Try Refresh now.',
    },
    {
      name: 'a removed connection',
      payload: { action: 'reconnect', code: 'ITEM_NOT_FOUND' },
      status: '! connection removed',
      hint: 'The bank no longer knows this connection. Reconnect to add it again.',
    },
  ] satisfies Array<{
    name: string;
    payload: Partial<AlertEntity['payload']>;
    status: string;
    hint: string;
  }>)(
    'says $name in the words of its Bank Sync row',
    async ({ payload, status, hint }) => {
      alerts = [alert('a', payload)];
      renderPage();
      const row = await rowIn('Needs you', 'Fixture a');
      expect(within(row).getByText(status)).toBeInTheDocument();
      expect(within(row).getByText(hint)).toBeInTheDocument();
      expect(within(row).getByText('since 3h ago')).toBeInTheDocument();
    },
  );

  it('marks unread alerts read when it shows them, and keeps them marked new', async () => {
    alerts = [alert('unread', {}), alert('read', {}, { isRead: true })];
    renderPage();
    await waitFor(() =>
      expect(calls).toContainEqual(['alerts-mark-read', { ids: ['unread'] }]),
    );
    expect(calls.filter(([name]) => name === 'alerts-mark-read')).toHaveLength(
      1,
    );
    // Read on the server now, but still new on this visit.
    await waitFor(() => expect(alerts[0].isRead).toBe(true));
    expect(
      within(await rowIn('Needs you', 'Fixture unread')).getByText('new'),
    ).toBeInTheDocument();
    expect(
      within(await rowIn('Needs you', 'Fixture read')).queryByText('new'),
    ).toBeNull();
  });

  it('dismisses an alert into the dismissed list', async () => {
    alerts = [alert('a', {}), alert('b', {})];
    renderPage();
    const row = await rowIn('Needs you', 'Fixture a');
    await userEvent.click(within(row).getByRole('button', { name: 'Dismiss' }));
    expect(calls).toContainEqual(['alerts-dismiss', { ids: ['a'] }]);
    await waitFor(() =>
      expect(
        within(screen.getByRole('list', { name: 'Needs you' })).queryByRole(
          'listitem',
          {
            name: 'Fixture a',
          },
        ),
      ).toBeNull(),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Show dismissed (1)' }),
    );
    expect(await rowIn('Dismissed', 'Fixture a')).toBeInTheDocument();
  });

  it('lists resolved alerts apart, without actions', async () => {
    alerts = [
      alert('done', {}, { state: 'resolved', resolvedAt: ago(2 * 24 * HOUR) }),
    ];
    renderPage();
    const row = await rowIn('Resolved', 'Fixture done');
    expect(within(row).getByText('resolved')).toBeInTheDocument();
    expect(within(row).getByText('resolved 2d ago')).toBeInTheDocument();
    // A removed connection's alerts are deleted, so resolved means fixed.
    expect(
      within(row).getByText('This connection is working again.'),
    ).toBeInTheDocument();
    expect(within(row).queryByRole('button')).toBeNull();
    expect(
      screen.getByText('Nothing needs you right now.'),
    ).toBeInTheDocument();
    expect(calls.filter(([name]) => name === 'alerts-mark-read')).toEqual([]);
  });

  it('opens Bank Sync from an alert', async () => {
    alerts = [alert('a', {})];
    renderPage();
    const row = await rowIn('Needs you', 'Fixture a');
    await userEvent.click(
      within(row).getByRole('button', { name: 'Open Bank Sync' }),
    );
    expect(screen.getByTestId('landed')).toHaveTextContent('/bank-sync');
  });

  it('shows a problem with Try again, never an empty inbox', async () => {
    getReply = () => ({ error: 'network-failure' });
    renderPage();
    const problem = await screen.findByRole('alert');
    expect(problem).toHaveTextContent('Alerts could not be loaded.');
    expect(screen.queryByText('Nothing needs you right now.')).toBeNull();
    getReply = null;
    alerts = [alert('a', {})];
    await userEvent.click(
      within(problem).getByRole('button', { name: 'Try again' }),
    );
    expect(await rowIn('Needs you', 'Fixture a')).toBeInTheDocument();
  });

  it.each([
    [
      'a budget the server does not serve',
      { error: 'budget-not-synced' },
      'Alerts come from your server. They show here once you are signed in and this budget syncs with it.',
    ],
    [
      'a server without bank connections',
      { data: { enabled: false, alerts: [], unread: 0 } },
      'Your server has no bank connections set up, so there is nothing to alert you about yet.',
    ],
  ] satisfies Array<[string, Reply, string]>)(
    'explains %s',
    async (_name, reply, text) => {
      getReply = () => reply;
      renderPage();
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );
});

describe('UnreadCount', () => {
  it('shows the unread count and nothing once it is zero', async () => {
    getReply = () => ({ data: { enabled: true, alerts: [], unread: 2 } });
    render(
      <TestProviders queryClient={createTestQueryClient()}>
        <span data-testid="count">
          <UnreadCount />
        </span>
      </TestProviders>,
    );
    expect(await screen.findByLabelText('2 unread')).toHaveTextContent('2');
  });

  it('shows nothing when nothing is unread', async () => {
    getReply = () => ({ data: { enabled: true, alerts: [], unread: 0 } });
    render(
      <TestProviders queryClient={createTestQueryClient()}>
        <span data-testid="count">
          <UnreadCount />
        </span>
      </TestProviders>,
    );
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.getByTestId('count')).toBeEmptyDOMElement();
  });
});
