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

import { ReviewQueuePage } from './ReviewQueuePage';

// The held list in Review (W2.3 slice 2), inside the real page and router.
// Only the budget's engine (`send`) is stood in for.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

// Read as local time, so the time shown does not depend on the machine.
const asOf = '2026-12-12T15:04:00';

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
  held('removed', 'locked', { kind: 'removal', bank: null }),
  held('missing', 'missing-row', { rowId: null, budget: null }),
  held('twin', 'duplicate-rows'),
  held('other', 'mapping-conflict'),
  held('closed', 'account-unavailable', {
    account: 'old',
    rowId: null,
    budget: null,
  }),
  held('opening:fa', 'locked', {
    kind: 'opening',
    bank: {
      date: '2026-11-01',
      amount: 300000,
      pending: false,
      payee: 'Starting balance',
    },
    budget: { date: '2026-11-01', amount: 100000, pending: false },
  }),
];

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

function renderPage() {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(accountQueries.lists(), [
    { id: 'card', name: 'Fixture card' } as AccountEntity,
    { id: 'old', name: 'Fixture old card' } as AccountEntity,
  ]);
  render(
    <TestProviders store={createTestAppStore()} queryClient={queryClient}>
      <MemoryRouter initialEntries={['/review']}>
        <Routes>
          <Route path="/review" element={<ReviewQueuePage />} />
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

const width = window.innerWidth;
beforeEach(() => vi.mocked(send).mockReset());
afterEach(() => {
  window.innerWidth = width;
});

describe('The held list in Review', () => {
  it('says why each transaction is held and what ends it, as of when it was read', async () => {
    serve({ data: { asOf, rows } });
    renderPage();

    expect(
      await screen.findByText(/as the bank last reported it, checked at 3:04/i),
    ).toBeInTheDocument();
    expect(screen.getByText('8 transactions')).toBeInTheDocument();

    const cases: Array<[string, string, string]> = [
      [
        'Fixture locked',
        'You reconciled this transaction, so bank sync does not change it.',
        'Unreconcile it to let the change in, or keep it as it is.',
      ],
      [
        'Fixture split',
        'You split this transaction, so bank sync does not change its amount.',
        'Change the split to the new amount, or remove the split.',
      ],
      [
        'Removed by the bank',
        'The bank removed this transaction, but you reconciled it, so bank sync keeps it.',
        'Delete it yourself if it should go.',
      ],
      [
        'Fixture missing',
        'Another device added this transaction, and it has not reached this budget yet.',
        'It clears once this budget syncs.',
      ],
      [
        'Fixture twin',
        'This transaction is in your budget more than once, so bank sync changes neither copy.',
        'Delete the copy you do not want.',
      ],
      [
        'Fixture other',
        'Bank sync wrote this transaction to a different row, so it leaves this one alone.',
        'If you made this copy, delete it. If not, sync again.',
      ],
      [
        'Fixture closed',
        'Its account is closed, so bank sync does not add it.',
        'Reopen the account to let it in.',
      ],
      [
        'Starting balance',
        'You reconciled the starting balance, so bank sync does not change it.',
        'Unreconcile it to let the change in, or keep it as it is.',
      ],
    ];
    for (const [title, why, ends] of cases) {
      const row = await rowOf(title);
      expect(within(row).getByText(why)).toBeInTheDocument();
      expect(within(row).getByText(ends)).toBeInTheDocument();
    }

    // Both versions, side by side.
    const locked = await rowOf('Fixture locked');
    expect(within(locked).getByText('−9.00')).toBeInTheDocument();
    expect(within(locked).getByText('−10.00')).toBeInTheDocument();
    // The account a row is in, or would go to.
    expect(
      within(await rowOf('Fixture closed')).getByText(/Fixture old card/),
    ).toBeInTheDocument();
    // Nothing to open when there is no row here.
    for (const title of ['Fixture missing', 'Fixture closed']) {
      expect(
        within(await rowOf(title)).queryByRole('button', {
          name: /Show transaction/,
        }),
      ).not.toBeInTheDocument();
    }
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

  it('opens the transaction itself on a phone', async () => {
    window.innerWidth = 375;
    serve({ data: { asOf, rows } });
    renderPage();

    await userEvent.click(
      within(await rowOf('Fixture split')).getByRole('button', {
        name: /Show transaction/,
      }),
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
        /could not read what bank sync holds back: the server cannot be reached/i,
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
    ['nothing is held', { data: { asOf, rows: [] } }],
    ['the budget is not served', { error: 'unauthorized' }],
    ['the budget is not synced', { error: 'budget-not-synced' }],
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
