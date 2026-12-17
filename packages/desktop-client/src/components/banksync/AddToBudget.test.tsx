import { MemoryRouter } from 'react-router';

import type { FinancialAccountListEntity } from '@actual-app/core/types/models';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { accountQueries } from '#accounts';
import { setAccountsSyncing } from '#accounts/accountsSlice';
import { Notifications } from '#components/Notifications';
import { ServerProvider } from '#components/ServerContext';
import { wealthQueries } from '#components/wealth/queries';
import { financialQueries } from '#financial/queries';
import {
  configureTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';
import { mergeLocalPrefs } from '#prefs/prefsSlice';
import { loadUserData } from '#users/usersSlice';

import { AddToBudgetProvider } from './AddToBudgetProvider';
import { BankConnections } from './BankConnections';
import { defaultStartDate } from './defaultStartDate';
import { BUSY_RETRY_MS, LATER_ROWS_MS } from './useAddToBudget';

const setHandlers = installFakeBackend();

type BankAccount = Partial<FinancialAccountListEntity> & {
  id: string;
  name: string;
};
type BudgetAccount = {
  id: string;
  name: string;
  offbudget?: number;
  closed?: number;
};
type Setup = {
  bank: BankAccount[];
  budget?: BudgetAccount[];
  /** Why the server refuses a bank account, by its ID. */
  refused?: Record<string, string>;
  /** The transactions the bank has sent so far, by bank account. */
  rows?: Record<string, number>;
  connectionIds?: string[];
  /** Signed in on a server, so accounts are added by themselves. */
  online?: boolean;
  /** What each budget account holds, in cents. */
  balances?: Record<string, number>;
  /** The budget could not be synced. */
  syncFails?: boolean;
};

/**
 * A server and a budget that keep what they are told, so a new account is
 * known only after it was made, as in the app.
 */
function setUp({
  bank,
  budget = [],
  refused = {},
  rows = {},
  connectionIds = ['conn-a'],
  online = false,
  balances = {},
  syncFails = false,
}: Setup) {
  const accounts = bank.map(account => ({
    type: 'bank' as const,
    currency: { code: 'USD', scale: 2 },
    actualFileId: null,
    actualAccountId: null as string | null,
    importStartDate: null as string | null,
    connections: [{ provider: 'plaid', connectionId: 'conn-a' }],
    collections: [],
    looksLike: null,
    holdings: null,
    leftOut: false,
    undecided: false,
    ...account,
  }));
  const budgetAccounts = budget.map(account => ({
    offbudget: 0,
    closed: 0,
    tombstone: 0,
    ...account,
  }));
  const written = new Map<string, number>();
  const events: string[] = [];
  const mapNew = vi.fn((args: unknown) => {
    const { id, name, importStartDate } = args as Record<string, string>;
    events.push(`map ${id}`);
    if (refused[id]) return { error: refused[id] };
    const account = accounts.find(a => a.id === id);
    if (!account) return { error: 'financial-account-not-found' };
    account.actualAccountId = `new-${id}`;
    account.undecided = false;
    account.importStartDate = importStartDate;
    budgetAccounts.push({
      id: `new-${id}`,
      name,
      offbudget: 0,
      closed: 0,
      tombstone: 0,
    });
    return { data: { ...account } };
  });
  const financialSync = vi.fn((): unknown => {
    let added = 0;
    for (const { id, actualAccountId } of accounts) {
      if (!actualAccountId) continue;
      const count = rows[id] ?? 0;
      added += count - (written.get(actualAccountId) ?? 0);
      written.set(actualAccountId, count);
    }
    return {
      data: {
        refresh: { configured: true, refreshed: 1, failed: [] },
        ledger: {
          added,
          addedIds: [],
          merged: 0,
          updated: 0,
          removed: 0,
          held: [],
          openings: { added: 0, updated: 0, held: [] },
          valuations: { added: 0, updated: 0, held: [] },
        },
      },
    };
  });
  setHandlers({
    'bank-connections-get': () => ({
      data: connectionIds.map(connectionId => ({
        provider: 'plaid',
        connectionId,
        institution: { id: null, name: `Fixture Bank ${connectionId}` },
        refreshEveryMs: 6 * 3_600_000,
        history: null,
        investments: null,
        health: {
          state: 'healthy',
          action: null,
          code: null,
          message: null,
          lastSuccessAt: new Date().toISOString(),
          lastFailureAt: null,
          nextRunAt: null,
        },
      })),
    }),
    'bank-connection-link-scope': () => ({ error: 'unauthorized' }),
    'financial-accounts-get': () => ({ data: accounts.map(a => ({ ...a })) }),
    'financial-account-map-new': mapNew,
    'financial-account-unmap': args => {
      const { id } = args as { id: string };
      events.push(`unmap ${id}`);
      const account = accounts.find(a => a.id === id);
      if (account) {
        Object.assign(account, {
          actualAccountId: null,
          leftOut: true,
          undecided: false,
        });
      }
      return { data: { ...account } };
    },
    'account-close': args => {
      const { id, forced } = args as { id: string; forced: boolean };
      events.push(`${forced ? 'delete' : 'close'} ${id}`);
      budgetAccounts.splice(
        budgetAccounts.findIndex(a => a.id === id),
        1,
      );
    },
    'account-update': args => {
      const { id, name } = args as { id: string; name: string };
      const account = budgetAccounts.find(a => a.id === id);
      if (account) account.name = name;
      return {};
    },
    'account-balance': args => balances[(args as { id: string }).id] ?? 0,
    sync: () => {
      events.push('sync');
      return syncFails ? { error: { reason: 'network' } } : {};
    },
    'load-prefs': () => ({ id: 'fixture-budget' }),
    'preferences/get': () => ({}),
    'load-global-prefs': () => ({}),
    'get-server-url': () => 'https://bigmoney.test',
    'get-server-version': () => ({ version: '1.0.0' }),
    'subscribe-get-login-methods': () => ({ methods: [] }),
    'subscribe-needs-bootstrap': () => ({ error: 'network-failure' }),
    'financial-sync': financialSync,
    'accounts-get': () => budgetAccounts.map(a => ({ ...a })),
    query: () => ({
      data: [...written]
        .filter(([, count]) => count > 0)
        .map(([account, count]) => ({ account, count })),
    }),
  });
  const queryClient = createTestQueryClient();
  // What the app has read before the press, and would keep using.
  queryClient.setQueryData(accountQueries.lists(), [
    ...budgetAccounts,
  ] as never);
  queryClient.setQueryData(
    financialQueries.accounts().queryKey,
    accounts.map(a => ({ ...a })),
  );
  const store = configureTestAppStore({ queryClient });
  if (online) {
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
    store.dispatch(mergeLocalPrefs({ id: 'fixture-budget' }));
  }
  const page = (
    <AddToBudgetProvider>
      <Notifications />
      <BankConnections />
    </AddToBudgetProvider>
  );
  render(
    <MemoryRouter>
      <TestProviders store={store} queryClient={queryClient}>
        {online ? <ServerProvider>{page}</ServerProvider> : page}
      </TestProviders>
    </MemoryRouter>,
  );
  return { mapNew, financialSync, store, rows, queryClient, accounts, events };
}

async function pressAdd() {
  await userEvent.click(
    await screen.findByRole('button', { name: /^Add to budget/ }),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Add to budget', () => {
  it('adds the very first account and brings its transactions in with one press', async () => {
    const { mapNew, financialSync } = setUp({
      bank: [{ id: 'card', name: 'Fixture card' }],
      rows: { card: 12 },
    });
    expect(
      await screen.findByText(
        '1 account is not in this budget yet: Fixture card',
      ),
    ).toBeVisible();
    expect(screen.getByText(/brings the last 90 days/)).toBeVisible();
    await pressAdd();

    expect(
      await screen.findByText(
        'Added Fixture card with 12 transactions from the last 90 days.',
      ),
    ).toBeVisible();
    expect(mapNew).toHaveBeenCalledExactlyOnceWith({
      id: 'card',
      name: 'Fixture card',
      importStartDate: defaultStartDate(),
    });
    expect(financialSync).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('button', { name: /1 of 1 in this budget/ }),
    ).toBeVisible();
    expect(screen.queryByText(/not in this budget yet/)).toBeNull();
  });

  it('says which account failed and why, beside the one that worked', async () => {
    setUp({
      bank: [
        { id: 'card', name: 'Fixture card' },
        { id: 'savings', name: 'Fixture savings' },
      ],
      refused: { card: 'network-failure' },
      rows: { savings: 1 },
    });
    await pressAdd();
    expect(
      await screen.findByText(
        'Added Fixture savings with 1 transaction from the last 90 days.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Fixture card was not added. Could not reach the server.',
    );
    // What is left can be tried again.
    expect(
      screen.getByText('1 account is not in this budget yet: Fixture card'),
    ).toBeVisible();
  });

  it("lets the bank's name be corrected right after adding", async () => {
    setUp({
      bank: [{ id: 'card', name: 'Fixture card' }],
      budget: [{ id: 'acct-1', name: 'Checking', closed: 1 }],
      rows: { card: 12 },
    });
    await pressAdd();
    await screen.findByText(/^Added Fixture card with 12/);
    await userEvent.click(
      screen.getByRole('button', { name: 'Rename Fixture card' }),
    );
    const field = screen.getByRole('textbox', {
      name: 'New name for Fixture card',
    });
    await userEvent.clear(field);
    await userEvent.type(field, 'Checking{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Name Checking already exists.',
    );
    await userEvent.clear(field);
    await userEvent.type(field, 'Everyday card{Enter}');
    expect(
      await screen.findByText(
        'Added Everyday card with 12 transactions from the last 90 days.',
      ),
    ).toBeVisible();
  });

  it('never adds an account linked again', async () => {
    const { mapNew } = setUp({
      bank: [
        { id: 'old', name: 'Old link', actualAccountId: 'acct-1' },
        { id: 'again', name: 'Linked again', looksLike: 'old' },
        { id: 'card', name: 'Fixture card' },
      ],
      budget: [{ id: 'acct-1', name: 'Checking' }],
    });
    expect(
      await screen.findByText(
        '1 account is not in this budget yet: Fixture card',
      ),
    ).toBeVisible();
    await pressAdd();
    await screen.findByText(/^Added Fixture card/);
    expect(mapNew).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /^Add to budget/ })).toBeNull();
  });

  it('asks first when a budget account no bank fills may be this one', async () => {
    const { mapNew } = setUp({
      bank: [{ id: 'card', name: 'Fixture card' }],
      budget: [
        { id: 'acct-1', name: 'My card' },
        { id: 'acct-2', name: 'Closed card', closed: 1 },
      ],
    });
    await pressAdd();
    const question = await screen.findByRole('group', {
      name: 'Already in this budget?',
    });
    expect(question).toHaveFocus();
    expect(question).toHaveTextContent(
      'Is Fixture card already in this budget? It may be: My card.',
    );
    expect(mapNew).not.toHaveBeenCalled();

    // An existing account is chosen in the accounts list.
    await userEvent.click(
      within(question).getByRole('button', { name: 'Yes, choose which' }),
    );
    expect(
      screen.getByRole('listitem', { name: 'Fixture card' }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: /0 of 1 in this budget/ }),
    ).toHaveFocus();
    expect(mapNew).not.toHaveBeenCalled();

    await pressAdd();
    await userEvent.click(
      screen.getByRole('button', { name: 'No, add it as new' }),
    );
    await screen.findByText(/^Added Fixture card/);
    expect(mapNew).toHaveBeenCalledTimes(1);
  });

  it('asks about an account that may be one linked before, though it is filled', async () => {
    const { mapNew } = setUp({
      bank: [
        { id: 'old', name: 'Old link', actualAccountId: 'acct-1' },
        { id: 'card', name: 'Fixture card', maybeSameAs: ['old'] },
      ],
      budget: [{ id: 'acct-1', name: 'My card' }],
    });
    await pressAdd();
    expect(await screen.findByText(/It may be: My card\./)).toBeVisible();
    expect(mapNew).not.toHaveBeenCalled();
  });

  it('brings in transactions the bank sends after the account was added', async () => {
    const { rows, financialSync } = setUp({
      bank: [{ id: 'card', name: 'Fixture card' }],
    });
    await pressAdd();
    expect(
      await screen.findByText(/The bank has not sent its transactions yet/),
    ).toBeVisible();
    rows.card = 30;
    await act(() => vi.advanceTimersByTimeAsync(LATER_ROWS_MS[0]));
    expect(
      await screen.findByText(/Added Fixture card with 30 transactions/),
    ).toBeVisible();
    expect(financialSync).toHaveBeenCalledTimes(2);
  });

  it('makes the pages opened next read the new account, not what they had', async () => {
    const { queryClient } = setUp({
      bank: [{ id: 'card', name: 'Fixture card' }],
      rows: { card: 2 },
    });
    const { queryKey } = wealthQueries.ledger([]);
    queryClient.setQueryData(queryKey, {} as never);
    await pressAdd();
    await screen.findByText(/with 2 transactions/);
    expect(queryClient.getQueryState(queryKey)?.isInvalidated).toBe(true);
  });

  it('waits for a bank sync already running instead of claiming it worked', async () => {
    const { store, financialSync } = setUp({
      bank: [{ id: 'card', name: 'Fixture card' }],
      rows: { card: 3 },
    });
    await screen.findByRole('button', { name: /^Add to budget/ });
    act(() => {
      store.dispatch(setAccountsSyncing({ ids: ['other'] }));
    });
    await pressAdd();
    expect(
      await screen.findByText(/Bringing in its transactions/),
    ).toBeVisible();
    expect(financialSync).not.toHaveBeenCalled();
    act(() => {
      store.dispatch(setAccountsSyncing({ ids: [] }));
    });
    await act(() => vi.advanceTimersByTimeAsync(BUSY_RETRY_MS));
    expect(
      await screen.findByText(/Added Fixture card with 3 transactions/),
    ).toBeVisible();
  });

  it('says when the account was added but its transactions were not', async () => {
    const { financialSync } = setUp({
      bank: [{ id: 'card', name: 'Fixture card' }],
    });
    financialSync.mockReturnValue({ error: 'network-failure' });
    await pressAdd();
    expect(await screen.findByText('Added Fixture card.')).toBeVisible();
    expect(
      screen.getByText(/The transactions could not be brought in yet/),
    ).toBeVisible();
  });

  it('gives the primary button to one connection with nothing in the budget, and only then', async () => {
    setUp({
      connectionIds: ['conn-a', 'conn-b'],
      bank: [
        { id: 'card', name: 'Fixture card' },
        {
          id: 'savings',
          name: 'Fixture savings',
          connections: [{ provider: 'plaid', connectionId: 'conn-b' }],
        },
      ],
    });
    const [first, second] = await screen.findAllByRole('button', {
      name: /^Add to budget/,
    });
    const connect = screen.getByRole('button', { name: 'Connect an account' });
    // Both are Normal, so they look the same; the first one does not.
    await waitFor(() => expect(second.className).not.toBe(first.className));
    expect(connect.className).toBe(second.className);
  });
});

describe('an account nobody decided about', () => {
  const card = {
    id: 'card',
    name: 'Fixture card',
    type: 'credit_card' as const,
    undecided: true,
  };

  it('is added by itself after the budget synced, and says so', async () => {
    const { mapNew, events } = setUp({
      online: true,
      bank: [card],
      rows: { card: 12 },
    });
    expect(
      await screen.findByText(
        /^Added to this budget, with the last 90 days: Fixture card/,
      ),
    ).toBeVisible();
    expect(mapNew).toHaveBeenCalledExactlyOnceWith({
      id: 'card',
      name: 'Fixture card',
      importStartDate: defaultStartDate(),
      onlyUndecided: true,
    });
    expect(events.indexOf('sync')).toBeGreaterThanOrEqual(0);
    expect(events.indexOf('sync')).toBeLessThan(events.indexOf('map card'));
    expect(
      await screen.findByText(
        'Added Fixture card with 12 transactions from the last 90 days.',
      ),
    ).toBeVisible();
  });

  it('brings in transactions that arrive later, without a press', async () => {
    const { rows } = setUp({ online: true, bank: [card] });
    expect(
      await screen.findByText(/The bank has not sent its transactions yet/),
    ).toBeVisible();
    rows.card = 30;
    await act(() => vi.advanceTimersByTimeAsync(LATER_ROWS_MS[0]));
    expect(
      await screen.findByText(/Added Fixture card with 30 transactions/),
    ).toBeVisible();
  });

  it('can be taken back, and then stays out', async () => {
    const { mapNew, events, queryClient } = setUp({
      online: true,
      bank: [card],
      rows: { card: 2 },
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Take it back' }),
    );
    await waitFor(() =>
      expect(events.filter(event => event !== 'sync')).toEqual([
        'map card',
        'unmap card',
        'delete new-card',
      ]),
    );
    expect(
      await screen.findByRole('button', { name: /0 of 1 in this budget/ }),
    ).toBeVisible();
    await act(async () => {
      await queryClient.invalidateQueries();
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      await queryClient.invalidateQueries();
    });
    expect(mapNew).toHaveBeenCalledTimes(1);
    // Nor is it offered again: the choice is made.
    expect(screen.queryByRole('button', { name: /^Add to budget/ })).toBeNull();
  });

  it('is added when its connection brings it while the app is open', async () => {
    const { accounts, mapNew, queryClient } = setUp({
      online: true,
      bank: [{ ...card, undecided: false, leftOut: true }],
    });
    await screen.findByRole('button', { name: /0 of 1 in this budget/ });
    Object.assign(accounts[0], { undecided: true, leftOut: false });
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(mapNew).toHaveBeenCalledTimes(1));
  });

  it.each<[string, Partial<Setup>]>([
    [
      'it looks like one linked before',
      { bank: [{ ...card, looksLike: 'x' }] },
    ],
    ['a choice was made', { bank: [{ ...card, undecided: false }] }],
    ['the budget could not sync', { syncFails: true }],
    [
      'a budget account no bank fills may be it',
      { budget: [{ id: 'mine', name: 'My card' }], balances: { mine: -5000 } },
    ],
    [
      'it is a bank account and any unfilled one is there',
      {
        bank: [{ ...card, type: 'bank' }],
        budget: [{ id: 'mine', name: 'My money' }],
        balances: { mine: 5000 },
      },
    ],
    [
      'the server has no undecided accounts yet',
      { bank: [{ ...card, undecided: undefined }] },
    ],
  ])('is not added when %s', async (_, setup) => {
    const { mapNew } = setUp({ online: true, bank: [card], ...setup });
    await screen.findByRole('button', { name: /0 of 1 in this budget/ });
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(mapNew).not.toHaveBeenCalled();
    expect(screen.queryByText(/^Added to this budget/)).toBeNull();
  });

  it('adds a card beside accounts that hold money: it is none of them', async () => {
    const { mapNew } = setUp({
      online: true,
      bank: [card],
      budget: [{ id: 'cash', name: 'Cash' }],
      balances: { cash: 5000 },
    });
    await waitFor(() => expect(mapNew).toHaveBeenCalledTimes(1));
  });

  it('says nothing when another device was first', async () => {
    const { mapNew } = setUp({
      online: true,
      bank: [card],
      refused: { card: 'financial-account-decided' },
    });
    await waitFor(() => expect(mapNew).toHaveBeenCalledTimes(1));
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(mapNew).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/was not added/)).toBeNull();
    expect(screen.queryByText(/^Added/)).toBeNull();
  });

  it('is left out for good by "Don\'t import"', async () => {
    const { events } = setUp({ bank: [card] });
    await userEvent.click(
      await screen.findByRole('button', { name: /0 of 1 in this budget/ }),
    );
    const row = screen.getByRole('listitem', { name: 'Fixture card' });
    await userEvent.click(
      within(row).getByRole('button', { name: "Don't import" }),
    );
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: "Don't import",
      }),
    );
    await waitFor(() => expect(events).toContain('unmap card'));
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /^Add to budget/ }),
      ).toBeNull(),
    );
  });
});
