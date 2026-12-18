import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type { AccountEntity, HeldRow } from '@actual-app/core/types/models';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { accountQueries } from '#accounts';
import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';

import { ReviewLane } from './ReviewLane';

// The held list in Review (W2.3 slice 2), inside the real page and router.
// Only the budget's engine (`send`) is stood in for.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

// Today at 15:04 local time: the list was read today, so only the time
// shows.
function todayAt1504() {
  const now = new Date();
  now.setHours(15, 4, 0, 0);
  return now.toISOString();
}
const asOf = todayAt1504();

function held(
  key: string,
  reason: HeldRow['reason'],
  patch: Partial<HeldRow> = {},
): HeldRow {
  return {
    kind: 'transaction',
    reason,
    key,
    account: 'card',
    rowId: `row-${key}`,
    bank: {
      date: '2026-12-01',
      amount: -1000,
      pending: false,
      payee: `Fixture ${key}`,
    },
    budget: { date: '2026-12-01', amount: -900, pending: false },
    ...patch,
  };
}

const rows: HeldRow[] = [
  held('locked', 'locked'),
  held('split', 'split', {
    bank: {
      date: '2026-12-02',
      amount: -2500,
      pending: false,
      payee: 'Fixture split',
    },
    budget: { date: '2026-12-02', amount: -2000, pending: false },
  }),
  held('missing', 'missing-row', { rowId: null, budget: null }),
  held('closed', 'account-unavailable', {
    account: 'old',
    rowId: null,
    budget: null,
  }),
];

const ACCOUNTS = [
  { id: 'card', name: 'Fixture card' },
  { id: 'old', name: 'Fixture old card' },
];

// Every sentence the list can show: one case per kind, reason and whether
// there is a row here, each in an account of its own so its row can be
// found by the account's name.
type Case = {
  kind: HeldRow['kind'];
  reason: HeldRow['reason'];
  hasRow: boolean;
  why: string;
  ends: string;
};
const SYNCS = 'It clears once this budget syncs.';
const CASES: Case[] = [
  {
    kind: 'transaction',
    reason: 'locked',
    hasRow: true,
    why: 'You reconciled this transaction, so bank sync does not change it.',
    ends: 'Unreconcile it to let the change in, or keep it as it is.',
  },
  {
    kind: 'transaction',
    reason: 'split',
    hasRow: true,
    why: 'You split this transaction, so bank sync does not change its amount.',
    ends: 'Change the split to the new amount, or remove the split.',
  },
  {
    kind: 'transaction',
    reason: 'missing-row',
    hasRow: false,
    why: 'Another device added this transaction, and it has not reached this budget yet.',
    ends: SYNCS,
  },
  {
    kind: 'transaction',
    reason: 'duplicate-rows',
    hasRow: true,
    why: 'This transaction is in your budget more than once, so bank sync changes neither copy.',
    ends: 'Delete the copy you do not want.',
  },
  {
    kind: 'transaction',
    reason: 'mapping-conflict',
    hasRow: true,
    why: 'Bank sync wrote this transaction to a different row, so it leaves this one alone.',
    ends: 'If you made this copy, delete it. Otherwise it clears once this budget syncs.',
  },
  {
    kind: 'transaction',
    reason: 'mapping-conflict',
    hasRow: false,
    why: 'A copy of this transaction was deleted here, and the row bank sync wrote has not reached this budget yet.',
    ends: SYNCS,
  },
  {
    kind: 'transaction',
    reason: 'account-unavailable',
    hasRow: true,
    why: 'Its account is closed, so bank sync does not change it.',
    ends: 'Reopen the account to let the change in.',
  },
  {
    kind: 'transaction',
    reason: 'account-unavailable',
    hasRow: false,
    why: 'Its account is closed or deleted, so bank sync does not add it.',
    ends: 'Reopen the account, or map the bank account to another account in Connections.',
  },
  {
    kind: 'removal',
    reason: 'locked',
    hasRow: true,
    why: 'The bank removed this transaction, but you reconciled it, so bank sync keeps it.',
    ends: 'Delete it yourself if it should go.',
  },
  {
    kind: 'removal',
    reason: 'split',
    hasRow: true,
    why: 'The bank removed this transaction, but you split it, so bank sync keeps it.',
    ends: 'Delete it yourself if it should go.',
  },
  {
    kind: 'removal',
    reason: 'missing-row',
    hasRow: false,
    why: 'The bank removed a transaction another device added, which has not reached this budget yet.',
    ends: SYNCS,
  },
  {
    kind: 'removal',
    reason: 'duplicate-rows',
    hasRow: true,
    why: 'The bank removed this transaction, but it is in your budget more than once, so bank sync keeps both.',
    ends: 'Delete the copies yourself if they should go.',
  },
  {
    kind: 'removal',
    reason: 'mapping-conflict',
    hasRow: true,
    why: 'The bank removed this transaction, but this copy is not the row bank sync wrote, so it keeps it.',
    ends: 'Delete it yourself if it should go.',
  },
  {
    kind: 'removal',
    reason: 'account-unavailable',
    hasRow: true,
    why: 'The bank removed this transaction, but its account is closed, so bank sync keeps it.',
    ends: 'Reopen the account to let the removal in, or delete it.',
  },
  {
    kind: 'opening',
    reason: 'locked',
    hasRow: true,
    why: 'You reconciled the starting balance, so bank sync does not change it.',
    ends: 'Unreconcile it to let the change in, or keep it as it is.',
  },
  {
    kind: 'opening',
    reason: 'split',
    hasRow: true,
    why: 'You split the starting balance, so bank sync does not change it.',
    ends: 'Remove the split to let the change in.',
  },
  {
    kind: 'opening',
    reason: 'duplicate-rows',
    hasRow: true,
    why: 'Bank sync cannot tell which copy of this starting balance is its own: there is more than one, or the one it wrote has not reached this budget yet.',
    ends: 'If you see two, delete the one you do not want. Otherwise it clears once this budget syncs.',
  },
  {
    kind: 'opening',
    reason: 'account-unavailable',
    hasRow: true,
    why: 'The account is closed, so bank sync does not change its starting balance.',
    ends: 'Reopen the account to let the change in.',
  },
  {
    kind: 'opening',
    reason: 'account-unavailable',
    hasRow: false,
    why: 'The account is closed or deleted, so bank sync does not set its starting balance.',
    ends: 'Reopen the account, or map the bank account to another account in Connections.',
  },
  {
    kind: 'opening',
    reason: 'missing-row',
    hasRow: false,
    why: 'Bank sync waits for rows for this account that another device wrote, which have not reached this budget yet.',
    ends: SYNCS,
  },
  {
    kind: 'opening',
    reason: 'mapping-conflict',
    hasRow: false,
    why: 'Bank sync waits for rows for this account that another device wrote, which have not reached this budget yet.',
    ends: SYNCS,
  },
];
function caseRow({ kind, reason, hasRow }: Case, i: number): HeldRow {
  return held(`case-${i}`, reason, {
    kind,
    account: `acct-${i}`,
    rowId: hasRow ? `row-case-${i}` : null,
    budget: hasRow
      ? { date: '2026-12-01', amount: -900, pending: false }
      : null,
    bank:
      kind === 'removal'
        ? null
        : {
            date: '2026-12-01',
            amount: -1000,
            pending: false,
            payee: `Fixture case ${i}`,
          },
  });
}

type Calls = { name: string; args: unknown }[];
function serve(review: unknown | (() => unknown)) {
  const listOf = typeof review === 'function' ? review : () => review;
  const calls: Calls = [];
  vi.mocked(send).mockImplementation((async (name: string, args?: unknown) => {
    calls.push({ name, args });
    switch (name) {
      case 'categorization-queue':
        return { items: [], undo: null };
      case 'financial-transfers-review':
      case 'financial-refunds-review':
        return { data: [] };
      case 'financial-held-review':
        return listOf();
      case 'get-categories':
        return { grouped: [], list: [] };
      default:
        return null;
    }
  }) as typeof send);
  return calls;
}

// Where "Show transaction" lands, and what it carries.
function Landed() {
  const location = useLocation();
  return (
    <pre data-testid="landed">
      {JSON.stringify({
        path: location.pathname,
        filters: location.state?.filterConditions ?? null,
      })}
    </pre>
  );
}

function renderPage(
  accounts: Array<{ id: string; name: string }> = ACCOUNTS,
  syncedPrefs: Record<string, string> = {},
) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(
    accountQueries.lists(),
    accounts.map(a => a as AccountEntity),
  );
  const store = createTestAppStore();
  store.dispatch(mergeSyncedPrefs(syncedPrefs));
  render(
    <TestProviders store={store} queryClient={queryClient}>
      <MemoryRouter initialEntries={['/review']}>
        <Routes>
          <Route path="/review" element={<ReviewLane />} />
          <Route path="/accounts/:id" element={<Landed />} />
          <Route path="/transactions/:id" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}
async function rowOf(text: string) {
  const list = await screen.findByRole('list', {
    name: 'Held back by bank sync',
  });
  const row = within(list)
    .getAllByRole('listitem')
    .find(r => within(r).queryByText(text));
  if (!row) throw new Error(`no row with ${text}`);
  return row;
}
function landed() {
  return JSON.parse(screen.getByTestId('landed').textContent ?? 'null');
}
const HIDDEN_NOTE =
  'Reconciled transactions are hidden in this account: choose Show reconciled transactions in its menu to see it.';

const width = window.innerWidth;
beforeEach(() => vi.mocked(send).mockReset());
afterEach(() => {
  window.innerWidth = width;
});

describe('The held list in Review', () => {
  it('says, for every kind and reason, why bank sync holds it back and what ends it', async () => {
    serve({ data: { asOf, rows: CASES.map(caseRow) } });
    renderPage(CASES.map((_, i) => ({ id: `acct-${i}`, name: `Case ${i}` })));

    for (const [i, { why, ends, hasRow }] of CASES.entries()) {
      const row = await rowOf(`Case ${i}`);
      expect(within(row).getByText(why)).toBeInTheDocument();
      expect(within(row).getByText(ends)).toBeInTheDocument();
      // Something to open only when there is a row here.
      expect(
        within(row).queryAllByRole('button', { name: /Show transaction/ }),
      ).toHaveLength(hasRow ? 1 : 0);
    }
  });

  it('gives a sentence for a reason this version does not know', async () => {
    serve({
      data: {
        asOf,
        rows: [held('new', 'some-new-reason' as HeldRow['reason'])],
      },
    });
    renderPage();

    const row = await rowOf('Fixture new');
    expect(
      within(row).getByText(
        'Bank sync holds this transaction back (some-new-reason).',
      ),
    ).toBeInTheDocument();
  });

  it('shows both versions and when the list was read', async () => {
    serve({ data: { asOf, rows } });
    renderPage();

    const heading = await screen.findByText(/as the bank last reported it/);
    // Read today: the time alone.
    expect(heading).toHaveTextContent(/checked at 3:04/);
    expect(heading).not.toHaveTextContent(/2026|Dec/);
    expect(screen.getByText('4 transactions')).toBeInTheDocument();
    const locked = await rowOf('Fixture locked');
    expect(within(locked).getByText('−9.00')).toBeInTheDocument();
    expect(within(locked).getByText('−10.00')).toBeInTheDocument();
    expect(
      within(await rowOf('Fixture closed')).getByText(/Fixture old card/),
    ).toBeInTheDocument();
  });

  it('gives the date with the time when the list was not read today', async () => {
    serve({ data: { asOf: '2020-01-02T15:04:00', rows } });
    renderPage();

    expect(
      await screen.findByText(/as the bank last reported it/),
    ).toHaveTextContent(/checked at Jan 2, 2020.*3:04/);
  });

  it('opens the account at the row on a wide screen', async () => {
    serve({ data: { asOf, rows } });
    renderPage();

    await userEvent.click(
      within(await rowOf('Fixture locked')).getByRole('button', {
        name: /Show transaction/,
      }),
    );

    expect(landed()).toEqual({
      path: '/accounts/card',
      filters: [
        { field: 'date', op: 'is', value: '2026-12-01', type: 'date' },
        { field: 'amount', op: 'is', value: -900, type: 'number' },
      ],
    });
  });

  it('says a reconciled row is hidden in its account when the account hides them', async () => {
    serve({ data: { asOf, rows } });
    renderPage(ACCOUNTS, { 'hide-reconciled-card': 'true' });

    expect(
      within(await rowOf('Fixture locked')).getByText(HIDDEN_NOTE),
    ).toBeInTheDocument();
    // Only reconciled rows, and only in an account that hides them.
    expect(
      within(await rowOf('Fixture split')).queryByText(HIDDEN_NOTE),
    ).not.toBeInTheDocument();
  });

  it('says nothing about hidden rows when the account shows them, or on a phone', async () => {
    serve({ data: { asOf, rows } });
    renderPage();
    expect(
      within(await rowOf('Fixture locked')).queryByText(HIDDEN_NOTE),
    ).not.toBeInTheDocument();
  });

  it('opens the transaction itself on a phone', async () => {
    window.innerWidth = 375;
    serve({ data: { asOf, rows } });
    renderPage(ACCOUNTS, { 'hide-reconciled-card': 'true' });

    const row = await rowOf('Fixture split');
    expect(
      within(await rowOf('Fixture locked')).queryByText(HIDDEN_NOTE),
    ).not.toBeInTheDocument();
    await userEvent.click(
      within(row).getByRole('button', { name: /Show transaction/ }),
    );

    expect(landed()).toEqual({
      path: '/transactions/row-split',
      filters: null,
    });
  });

  it('says the list could not be read, never that nothing is held, and tries again', async () => {
    let answer: unknown = { error: 'network-failure' };
    const calls = serve(() => answer);
    renderPage();

    expect(
      await screen.findByText(
        'Could not read what bank sync holds back: the server cannot be reached.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('list', { name: 'Held back by bank sync' }),
    ).not.toBeInTheDocument();

    answer = { data: { asOf, rows: [held('locked', 'locked')] } };
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await rowOf('Fixture locked')).toBeInTheDocument();
    expect(calls.filter(c => c.name === 'financial-held-review')).toHaveLength(
      2,
    );
    expect(screen.queryByText(/could not read/i)).not.toBeInTheDocument();
  });

  it.each([
    [
      'an error from the server',
      () => ({ error: 'internal-error' }),
      'Could not read what bank sync holds back. Try again in a moment.',
    ],
    [
      'a failure in this budget',
      () => {
        throw new Error('database is locked');
      },
      'Could not read what bank sync holds back from this budget. Try again, or reload the app.',
    ],
  ])('tells %s apart from an unreachable server', async (_, answer, text) => {
    serve(answer);
    renderPage();

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/cannot be reached/)).not.toBeInTheDocument();
    // The server's code is for the log, not the person.
    expect(screen.queryByText(/internal-error/)).not.toBeInTheDocument();
  });

  it('says a problem below the lane title, not ahead of it', async () => {
    serve(() => ({ error: 'internal-error' }));
    renderPage();

    const problem = await screen.findByRole('alert');
    const title = screen.getByRole('heading', { name: 'Needs you' });
    expect(
      title.compareDocumentPosition(problem) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([
    ['nothing is held', { data: { asOf, rows: [] } }],
    ['the budget is not served', { error: 'unauthorized' }],
    ['the budget is not synced', { error: 'budget-not-synced' }],
    ['no bank connections are set up', { error: 'financial-not-configured' }],
  ])('shows nothing when %s', async (_, answer) => {
    const calls = serve(answer);
    renderPage();

    await waitFor(() =>
      expect(calls.map(c => c.name)).toContain('financial-held-review'),
    );
    expect(await screen.findByText('Nothing to review')).toBeInTheDocument();
    expect(
      screen.queryByText('Held back by bank sync'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/could not read/i)).not.toBeInTheDocument();
  });
});
