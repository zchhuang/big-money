import {
  MemoryRouter,
  NavLink,
  Route,
  Routes,
  useLocation,
} from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  AlertEntity,
  BackupAttentionAlert,
} from '@actual-app/core/types/models';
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

type ConnectionAlert = Extract<AlertEntity, { type: 'connection.attention' }>;
type LargeAlert = Extract<AlertEntity, { type: 'transaction.large' }>;

function alert(
  id: string,
  payload: Partial<ConnectionAlert['payload']>,
  patch: Partial<Omit<ConnectionAlert, 'type' | 'payload'>> = {},
): ConnectionAlert {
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

type OneLarge = Extract<LargeAlert['payload'], { kind: 'transaction' }>;

function largeAlert(
  id: string,
  payload: Partial<OneLarge> = {},
  patch: Partial<Omit<LargeAlert, 'type' | 'payload'>> = {},
): LargeAlert {
  return {
    id,
    type: 'transaction.large',
    severity: 'info',
    state: 'open',
    payload: {
      kind: 'transaction',
      provider: 'plaid',
      connectionId: 'item-1',
      accountId: 'acct-1',
      accountName: 'Fixture Checking',
      transactionId: `txn-${id}`,
      amount: { code: 'USD', scale: 2, minor: '-64999' },
      merchant: `Fixture Furniture ${id}`,
      date: '2026-12-10',
      pending: false,
      ...payload,
    },
    openedAt: ago(2 * HOUR),
    lastSeenAt: ago(HOUR),
    changedAt: ago(2 * HOUR),
    resolvedAt: null,
    isRead: false,
    isDismissed: false,
    ...patch,
  };
}

type LowAlert = Extract<AlertEntity, { type: 'balance.low' }>;

function lowAlert(
  id: string,
  patch: Partial<Omit<LowAlert, 'type' | 'payload'>> = {},
  balance = '12050',
  ended?: LowAlert['payload']['ended'],
): LowAlert {
  return {
    id,
    type: 'balance.low',
    severity: 'warning',
    state: 'open',
    payload: {
      accountId: 'acct-1',
      accountName: `Fixture Checking ${id}`,
      balance: { code: 'USD', scale: 2, minor: balance },
      threshold: { code: 'USD', scale: 2, minor: '20000' },
      recoversAt: { code: 'USD', scale: 2, minor: '22500' },
      asOf: ago(HOUR),
      ...(ended && { ended }),
    },
    openedAt: ago(HOUR),
    lastSeenAt: ago(HOUR),
    changedAt: ago(HOUR),
    resolvedAt: null,
    isRead: false,
    isDismissed: false,
    ...patch,
  };
}

type BudgetAlert = Extract<AlertEntity, { type: 'budget.limit' }>;

function budgetAlert(
  id: string,
  payload: Partial<BudgetAlert['payload']> = {},
  patch: Partial<Omit<BudgetAlert, 'type' | 'payload'>> = {},
): BudgetAlert {
  const usd = (minor: string) => ({ code: 'USD', scale: 2, minor });
  return {
    ...lowAlert(id),
    type: 'budget.limit',
    payload: {
      budgetId: 'budget-1',
      // The tests' own month (`currentDay`).
      month: '2017-01',
      categoryId: `cat-${id}`,
      categoryName: `Fixture ${id}`,
      level: 'close',
      spent: usd('41800'),
      limit: usd('50000'),
      due: usd('0'),
      asOf: '2017-01-01',
      told: 'close',
      ...payload,
    },
    ...patch,
  };
}

type BillAlert = Extract<AlertEntity, { type: 'bill.attention' }>;

function billAlert(
  id: string,
  payload: Partial<BillAlert['payload']> = {},
  patch: Partial<Omit<BillAlert, 'type' | 'payload'>> = {},
): BillAlert {
  const usd = (minor: string) => ({ code: 'USD', scale: 2, minor });
  return {
    ...lowAlert(id),
    type: 'bill.attention',
    payload: {
      budgetId: 'budget-1',
      scheduleId: `schedule-${id}`,
      name: `Fixture ${id}`,
      date: '2017-01-03',
      reason: 'low',
      amount: usd('120000'),
      isAbout: false,
      accountName: 'Fixture Checking',
      short: usd('80000'),
      asOf: '2017-01-01',
      told: 'low',
      ...payload,
    },
    ...patch,
  };
}

type HeldAlert = Extract<AlertEntity, { type: 'held.attention' }>;

function heldAlert(
  payload: Partial<HeldAlert['payload']> = {},
  patch: Partial<Omit<HeldAlert, 'type' | 'payload'>> = {},
): HeldAlert {
  return {
    ...lowAlert('held'),
    type: 'held.attention',
    payload: {
      budgetId: 'budget-1',
      count: 3,
      accountNames: ['Fixture Checking', 'Fixture Card'],
      asOf: '2017-01-01',
      told: [],
      news: 1,
      ...payload,
    },
    ...patch,
  };
}

type Reply = { data: unknown } | { error: string };
let alerts: AlertEntity[];
let getReply: (() => Reply) | null;
let calls: Array<[string, unknown]>;
let markReadFails: boolean;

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
    if (name === 'alerts-mark-read' && markReadFails) {
      return { error: 'network-failure' };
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
  const { pathname, search } = useLocation();
  return <p data-testid="landed">{pathname + search}</p>;
}

function renderPage(entry = '/inbox') {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={[entry]}>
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
          <Route path="/connections" element={<Landed />} />
          <Route path="/budget" element={<Landed />} />
          <Route path="/schedules" element={<Landed />} />
          <Route path="/review" element={<Landed />} />
          <Route path="/more" element={<Landed />} />
          <Route path="/settings/general" element={<Landed />} />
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
  markReadFails = false;
  serve();
});

describe('AlertsPage', () => {
  it('marks the alert a phone notification opened, even a dismissed one', async () => {
    alerts = [
      alert('a', {}),
      alert('b', {}, { isDismissed: true, isRead: true }),
    ];
    renderPage('/inbox?alert=b');
    const opened = await rowIn('Dismissed', 'Fixture b');
    expect(opened).toHaveAttribute('aria-current', 'true');
    expect(await rowIn('Needs you', 'Fixture a')).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('sends a stopped phone to Settings', async () => {
    alerts = [
      {
        id: 'p',
        type: 'channel.push_stopped',
        severity: 'warning',
        state: 'open',
        payload: { channelId: 'c1', userId: 'me', label: 'Fixture Phone' },
        openedAt: ago(HOUR),
        lastSeenAt: ago(HOUR),
        changedAt: ago(HOUR),
        resolvedAt: null,
        isRead: false,
        isDismissed: false,
      },
    ];
    renderPage();
    const row = await rowIn('Needs you', 'Fixture Phone');
    expect(row).toHaveTextContent('! notifications stopped');
    await userEvent.click(
      within(row).getByRole('button', { name: 'Open Settings' }),
    );
    expect(await screen.findByTestId('landed')).toHaveTextContent(
      '/settings/general',
    );
  });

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
    'says $name in the words of its Connections row',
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

  it('offers only Open Connections on a dismissed alert', async () => {
    alerts = [alert('a', {}, { isDismissed: true, isRead: true })];
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Show dismissed (1)' }),
    );
    const row = await rowIn('Dismissed', 'Fixture a');
    expect(
      within(row).getByRole('button', { name: 'Open Connections' }),
    ).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Dismiss' })).toBeNull();
  });

  it('heads the open alerts with a visible "Needs you"', async () => {
    alerts = [alert('a', {})];
    renderPage();
    expect(
      await screen.findByRole('heading', { name: 'Needs you' }),
    ).toBeVisible();
  });

  it('keeps an alert unread when marking it read fails, quietly, and tries again next time', async () => {
    markReadFails = true;
    alerts = [alert('a', {}), alert('b', {}, { isRead: true })];
    renderPage();
    await waitFor(() =>
      expect(calls).toContainEqual(['alerts-mark-read', { ids: ['a'] }]),
    );
    const row = await rowIn('Needs you', 'Fixture a');
    // No error for a step the person did not take, and Dismiss still works.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(within(row).getByRole('button', { name: 'Dismiss' })).toBeEnabled();
    expect(alerts[0].isRead).toBe(false);

    // The next read of the inbox (here after dismissing another alert;
    // otherwise its poll or a refocus) marks it again.
    markReadFails = false;
    const other = await rowIn('Needs you', 'Fixture b');
    await userEvent.click(
      within(other).getByRole('button', { name: 'Dismiss' }),
    );
    await waitFor(() => expect(alerts[0].isRead).toBe(true));
    expect(calls.filter(([name]) => name === 'alerts-mark-read')).toHaveLength(
      2,
    );
  });

  it('does not hold Dismiss while the page marks alerts read', async () => {
    const gate: { release?: () => void } = {};
    vi.mocked(send).mockImplementation((async (name: string, args: unknown) => {
      calls.push([name, args]);
      if (name === 'alerts-mark-read') {
        await new Promise<void>(resolve => (gate.release = resolve));
        return { data: { updated: 1 } };
      }
      if (name === 'alerts-dismiss') return { data: { updated: 1 } };
      return {
        data: { enabled: true, alerts: [alert('a', {})], unread: 1 },
      };
    }) as unknown as typeof send);
    renderPage();
    await waitFor(() => expect(gate.release).toBeDefined());
    const row = await rowIn('Needs you', 'Fixture a');
    expect(within(row).getByRole('button', { name: 'Dismiss' })).toBeEnabled();
    gate.release?.();
  });

  it('shows a large charge with its amount and account, and only Dismiss', async () => {
    alerts = [
      largeAlert('a'),
      largeAlert('b', {
        pending: true,
        amount: { code: 'EUR', scale: 2, minor: '-120050' },
      }),
    ];
    renderPage();
    const posted = await rowIn('Needs you', 'Fixture Furniture a');
    expect(within(posted).getByText('$649.99')).toBeInTheDocument();
    expect(
      within(posted).getByText('A large charge on Fixture Checking.'),
    ).toBeInTheDocument();
    expect(within(posted).getByText('2h ago')).toBeInTheDocument();
    expect(
      within(posted).queryByRole('button', { name: 'Open Connections' }),
    ).toBeNull();
    expect(
      within(posted).getByRole('button', { name: 'Dismiss' }),
    ).toBeInTheDocument();

    const pending = await rowIn('Needs you', 'Fixture Furniture b');
    expect(within(pending).getByText('€1,200.50')).toBeInTheDocument();
    expect(
      within(pending).getByText(
        'A large charge on Fixture Checking, still pending.',
      ),
    ).toBeInTheDocument();
  });

  it('names a charge with no merchant, and words a batch of the rest', async () => {
    alerts = [
      largeAlert('a', { merchant: '  ' }),
      {
        ...largeAlert('b'),
        payload: {
          kind: 'batch',
          provider: 'plaid',
          connectionId: 'item-1',
          institutionName: 'Fixture Credit Union',
          transactionIds: ['txn-1', 'txn-2', 'txn-3'],
        },
      },
    ];
    renderPage();
    const unnamed = await rowIn('Needs you', 'Large transaction');
    expect(within(unnamed).getByText('$649.99')).toBeInTheDocument();
    const batch = await rowIn('Needs you', '3 more large transactions');
    expect(
      within(batch).getByText(
        'They arrived together from Fixture Credit Union. Check them in your accounts.',
      ),
    ).toBeInTheDocument();
    expect(within(batch).getByText('3 more')).toBeInTheDocument();
    expect(
      within(batch).queryByRole('button', { name: 'Open Connections' }),
    ).toBeNull();
  });

  it('shows a low balance with the balance and the threshold set', async () => {
    alerts = [
      lowAlert('a'),
      lowAlert(
        'b',
        { state: 'resolved', resolvedAt: ago(HOUR), isRead: true },
        '23000',
        'recovered',
      ),
      lowAlert('c', {}, '-2500'),
      // Back over the threshold, short of the margin: still open.
      lowAlert('d', {}, '21000'),
    ];
    renderPage();
    const low = await rowIn('Needs you', 'Fixture Checking a');
    expect(within(low).getByText('$120.50')).toBeInTheDocument();
    expect(
      within(low).getByText('Below the $200.00 you set.'),
    ).toBeInTheDocument();
    expect(
      within(low).queryByRole('button', { name: 'Open Connections' }),
    ).toBeNull();
    expect(
      within(low).getByRole('button', { name: 'Dismiss' }),
    ).toBeInTheDocument();
    // Overdrawn keeps its sign.
    const overdrawn = await rowIn('Needs you', 'Fixture Checking c');
    expect(within(overdrawn).getByText('-$25.00')).toBeInTheDocument();
    const band = await rowIn('Needs you', 'Fixture Checking d');
    expect(
      within(band).getByText('Not yet back above $225.00.'),
    ).toBeInTheDocument();
    // Resolved with the balance that cleared it.
    const back = await rowIn('Resolved', 'Fixture Checking b');
    expect(within(back).getByText('$230.00')).toBeInTheDocument();
    expect(within(back).getByText('Back to $230.00.')).toBeInTheDocument();
  });

  it.each([
    ['unwatched', 'No longer watched.'],
    ['turned-off', 'Low-balance alerts were turned off.'],
  ] as const)(
    'says a low balance ended because it was %s',
    async (ended, text) => {
      alerts = [
        lowAlert(
          'u',
          { state: 'resolved', resolvedAt: ago(HOUR), isRead: true },
          '15000',
          ended,
        ),
      ];
      renderPage();
      const row = await rowIn('Resolved', 'Fixture Checking u');
      expect(within(row).getByText(text)).toBeInTheDocument();
      expect(within(row).queryByText('Back to $150.00.')).toBeNull();
    },
  );

  it('says "resolved just now" under a minute, for every type', async () => {
    alerts = [
      alert('conn', {}, { state: 'resolved', resolvedAt: ago(20_000) }),
      largeAlert('big', {}, { state: 'resolved', resolvedAt: ago(20_000) }),
      lowAlert('low', { state: 'resolved', resolvedAt: ago(20_000) }),
    ];
    renderPage();
    for (const title of [
      'Fixture conn',
      'Fixture Furniture big',
      'Fixture Checking low',
    ]) {
      const row = await rowIn('Resolved', title);
      expect(within(row).getByText('resolved just now')).toBeInTheDocument();
    }
  });

  it.each([
    {
      name: 'a failed backup, by its fixed phrase',
      payload: {
        reason: 'failed',
        lastSuccessAt: ago(30 * HOUR),
        lastFailureAt: ago(HOUR),
        code: 'space',
      },
      status: '! backup failed',
      hint: 'The backup folder is full. The last backup was 30h ago. Check the server log or /health for details.',
    },
    {
      name: 'backups overdue, never made',
      payload: {
        reason: 'stale',
        lastSuccessAt: null,
        lastFailureAt: null,
        code: null,
      },
      status: '! backup overdue',
      hint: 'No backup has been made yet. Check the server log or /health for details.',
    },
    {
      name: 'backups not set up, pointing to Settings',
      payload: {
        reason: 'no-key',
        lastSuccessAt: null,
        lastFailureAt: null,
        code: null,
      },
      status: '! not set up',
      hint: 'Backups are on, but no backup key is saved yet. Open Settings to save one.',
    },
    {
      name: 'backups that could not go off-site, by how many',
      payload: {
        reason: 'failed',
        lastSuccessAt: ago(HOUR),
        lastFailureAt: null,
        code: 'offsite-skipped',
        skipped: 2,
      },
      status: '! not all off-site',
      hint: '2 backups could not be uploaded off-site; the others are there. Check the server log or /health for details.',
    },
  ] satisfies Array<{
    name: string;
    payload: BackupAttentionAlert['payload'];
    status: string;
    hint: string;
  }>)(
    'says $name, with Dismiss and no Connections link',
    async ({ payload, status, hint }) => {
      alerts = [
        {
          ...alert('backup', {}),
          type: 'backup.attention',
          payload,
        },
      ];
      renderPage();
      const row = await rowIn('Needs you', 'Server backups');
      expect(within(row).getByText(status)).toBeInTheDocument();
      expect(within(row).getByText(hint)).toBeInTheDocument();
      expect(
        within(row).getByRole('button', { name: 'Dismiss' }),
      ).toBeEnabled();
      expect(
        within(row).queryByRole('button', { name: 'Open Connections' }),
      ).toBeNull();
    },
  );

  it('says the backup key changed, and that backups before then need the old key', async () => {
    alerts = [
      {
        ...alert('key', {}, { severity: 'info' }),
        type: 'backup.key-changed',
        payload: { changedAt: '2026-11-03T12:00:00.000Z' },
      },
    ];
    renderPage();
    const row = await rowIn('Needs you', 'Backup key changed');
    expect(within(row).getByText('key changed')).toBeInTheDocument();
    expect(
      within(row).getByText(
        'Keep your old key: backups made before Nov 3, 2026 need it.',
      ),
    ).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Dismiss' })).toBeEnabled();
    expect(
      within(row).queryByRole('button', { name: 'Open Connections' }),
    ).toBeNull();
  });

  it('says a backup resolved a moment ago resolved just now, with no actions', async () => {
    alerts = [
      {
        ...alert('backup', {}, { state: 'resolved', resolvedAt: ago(10_000) }),
        type: 'backup.attention',
        payload: {
          reason: 'failed',
          lastSuccessAt: null,
          lastFailureAt: ago(HOUR),
          code: 'key',
        },
      },
    ];
    renderPage();
    const row = await rowIn('Resolved', 'Server backups');
    expect(within(row).getByText('resolved just now')).toBeInTheDocument();
    expect(
      within(row).getByText('Backups no longer need attention.'),
    ).toBeInTheDocument();
    expect(within(row).queryByRole('button')).toBeNull();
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

  it('opens Connections from an alert', async () => {
    alerts = [alert('a', {})];
    renderPage();
    const row = await rowIn('Needs you', 'Fixture a');
    await userEvent.click(
      within(row).getByRole('button', { name: 'Open Connections' }),
    );
    // Connections opens on the alert's own connection.
    expect(screen.getByTestId('landed')).toHaveTextContent(
      '/connections?connection=item-a',
    );
  });

  it('goes back to More from the phone header', async () => {
    const width = window.innerWidth;
    window.innerWidth = 375;
    try {
      alerts = [alert('a', {})];
      renderPage();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Back' }),
      );
      expect(screen.getByTestId('landed')).toHaveTextContent('/more');
    } finally {
      window.innerWidth = width;
    }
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
  it('shows the unread count, and a link names it in words', async () => {
    getReply = () => ({ data: { enabled: true, alerts: [], unread: 2 } });
    render(
      <TestProviders queryClient={createTestQueryClient()}>
        <MemoryRouter>
          <NavLink to="/inbox">
            Alerts
            <UnreadCount />
          </NavLink>
        </MemoryRouter>
      </TestProviders>,
    );
    // Seen: the figure. Heard: the words, not a bare "2".
    expect(
      await screen.findByRole('link', { name: 'Alerts, 2 unread alerts' }),
    ).toHaveTextContent('2');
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

  it('says how a budget stands, and opens it at the category', async () => {
    const usd = (minor: string) => ({ code: 'USD', scale: 2, minor });
    alerts = [
      budgetAlert('food'),
      budgetAlert('fun', { level: 'over', spent: usd('51240') }),
      budgetAlert('month', {
        categoryId: null,
        categoryName: null,
        level: 'over',
        due: usd('9000'),
      }),
      budgetAlert(
        'gas',
        { ended: 'within' },
        { state: 'resolved', resolvedAt: ago(HOUR) },
      ),
    ];
    renderPage();
    const row = (name: string) => screen.findByRole('listitem', { name });
    expect(await row('Fixture food')).toHaveTextContent(
      '$418.00 of $500.00 spent. 30 days left in the month.',
    );
    expect(await row('Fixture food')).toHaveTextContent('$82.00 left');
    expect(await row('Fixture fun')).toHaveTextContent('! $12.40 over');
    expect(await row('January as a whole')).toHaveTextContent(
      '$418.00 of $500.00 spent, with $90.00 of scheduled payments to come.',
    );
    expect(await row('January as a whole')).toHaveTextContent('! $8.00 over');
    expect(await row('Fixture gas')).toHaveTextContent(
      'No longer close or over, by your settings.',
    );
    await userEvent.click(
      within(await row('Fixture food')).getByRole('button', {
        name: 'Open Budget',
      }),
    );
    expect(screen.getByTestId('landed')).toHaveTextContent(
      '/budget?category=cat-food&alert=food',
    );
  });

  it('says what a bill needs, and opens the expected payments', async () => {
    const overdue = { reason: 'overdue', short: null } as const;
    alerts = [
      billAlert('rent'),
      billAlert('power', { isAbout: true }),
      billAlert('gym', overdue),
      billAlert('water', { ...overdue, amount: null }),
      billAlert(
        'car',
        { ended: 'settled' },
        { state: 'resolved', resolvedAt: ago(HOUR) },
      ),
    ];
    renderPage();
    const row = (name: string) => screen.findByRole('listitem', { name });
    expect(await row('Fixture rent')).toHaveTextContent(
      '$1,200.00 is due Jan 3. Fixture Checking looks too low, counting what is scheduled before it.',
    );
    expect(await row('Fixture rent')).toHaveTextContent('! $800.00 short');
    expect(await row('Fixture power')).toHaveTextContent(
      'About $1,200.00 is due Jan 3.',
    );
    expect(await row('Fixture gym')).toHaveTextContent(
      '$1,200.00 was due Jan 3, and no payment has shown up.',
    );
    expect(await row('Fixture gym')).toHaveTextContent('! overdue');
    expect(await row('Fixture water')).toHaveTextContent(
      'It was due Jan 3, and no payment has shown up.',
    );
    expect(await row('Fixture car')).toHaveTextContent(
      'No longer short: it was paid, or the account covers it.',
    );
    await userEvent.click(
      within(await row('Fixture rent')).getByRole('button', {
        name: 'Open expected payments',
      }),
    );
    expect(screen.getByTestId('landed')).toHaveTextContent('/schedules');
  });

  it('says what bank sync holds back and where, and opens Review', async () => {
    alerts = [heldAlert()];
    renderPage();
    const row = await screen.findByRole('listitem', {
      name: 'Bank changes held back',
    });
    expect(row).toHaveTextContent('! 3 held back');
    expect(row).toHaveTextContent('In Fixture Checking and Fixture Card.');
    await userEvent.click(
      within(row).getByRole('button', { name: 'Open Review' }),
    );
    expect(screen.getByTestId('landed')).toHaveTextContent('/review');
  });

  it('says when nothing is held back any more', async () => {
    alerts = [
      heldAlert(
        { ended: 'settled' },
        { state: 'resolved', resolvedAt: ago(HOUR) },
      ),
    ];
    renderPage();
    expect(
      await screen.findByRole('listitem', { name: 'Bank changes held back' }),
    ).toHaveTextContent('Nothing is held back any more.');
  });
});
