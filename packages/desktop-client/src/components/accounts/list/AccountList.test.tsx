import { MemoryRouter, Route, Routes } from 'react-router';

import { render, screen, within } from '@testing-library/react';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';

import { DesktopAccountsLayout } from './DesktopAccountsLayout';

// The real list, hooks and Wealth model; a fake backend answers for the
// budget's engine. Every name and figure is invented. Tests run on 2017-01-01.
const setHandlers = installFakeBackend();

const bankAccount = (
  actualAccountId: string,
  type: string,
  connectionId: string,
) => ({
  id: `bank-${actualAccountId}`,
  name: 'Fixture',
  type,
  actualAccountId,
  connections: [{ provider: 'plaid', connectionId }],
  collections: [
    {
      provider: 'plaid',
      connectionId,
      seenAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      missing: false,
    },
  ],
});
const connection = (connectionId: string, health: object) => ({
  provider: 'plaid',
  connectionId,
  institution: { id: null, name: 'Fixture Bank' },
  health: { action: null, lastSuccessAt: null, ...health },
});

let financialAccounts: object;

beforeEach(() => {
  window.innerWidth = 1440;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  financialAccounts = {
    data: [
      bankAccount('checking', 'bank', 'good'),
      bankAccount('card', 'credit_card', 'expired'),
      bankAccount('broker', 'investment', 'good'),
    ],
  };
  const starting = [
    { account: 'checking', date: '2016-10-01', amount: 100_000 },
    { account: 'card', date: '2016-10-01', amount: -4_000 },
    { account: 'ira', date: '2016-10-01', amount: 30_000 },
  ];
  setHandlers({
    'accounts-get': () => [
      { id: 'checking', name: 'Fixture Checking', offbudget: 0, closed: 0 },
      { id: 'card', name: 'Fixture Card', offbudget: 0, closed: 0 },
      { id: 'broker', name: 'Fixture Brokerage', offbudget: 1, closed: 0 },
      { id: 'ira', name: 'Fixture IRA', offbudget: 1, closed: 0 },
      { id: 'old', name: 'Fixture Old', offbudget: 0, closed: 1 },
    ],
    'account-groups-get': () => [],
    'financial-accounts-get': () => financialAccounts,
    'bank-connections-get': () => ({
      data: [
        connection('good', { state: 'ok' }),
        connection('expired', {
          state: 'action_needed',
          action: 'reauthorize',
        }),
      ],
    }),
    'portfolio-overview-get': () => ({ error: 'financial-not-configured' }),
    'financial-balance-check': () => null,
    // Each query is told by what it selects: its filters name the same
    // fields across queries (a bank row dated tomorrow counts in totals).
    query: args => {
      const selected = JSON.stringify(
        (args as { selectExpressions: unknown }).selectExpressions,
      );
      const isRows = /imported_id|"transfer_id"/.test(selected);
      return { data: isRows ? [] : starting };
    },
  });
});

const { innerWidth } = window;
afterEach(() => {
  window.innerWidth = innerWidth;
  vi.unstubAllGlobals();
});

function renderList() {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={['/accounts']}>
        <Routes>
          <Route element={<DesktopAccountsLayout />}>
            <Route path="/accounts" element={<p>The rows</p>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

const accountRow = (name: RegExp) => screen.findByRole('row', { name });

describe('AccountList', () => {
  it('shows each type with its total and how current each account is', async () => {
    renderList();
    expect(await accountRow(/Fixture Checking/)).toHaveTextContent(
      /2h.*1,000\.00/,
    );
    expect(await accountRow(/Fixture Card/)).toHaveTextContent(
      /! login expired.*−40\.00/,
    );
    expect(await accountRow(/Fixture IRA/)).toHaveTextContent(
      /by hand.*300\.00/,
    );
    const cards = screen.getByRole('link', { name: /^Credit cards/ });
    expect(cards).toHaveTextContent('−40.00');
    expect(cards).toHaveAttribute('href', '/accounts/card');
  });

  it('says a balance is unknown, and how many a total leaves out', async () => {
    renderList();
    const brokerage = await accountRow(/Fixture Brokerage/);
    expect(brokerage).toHaveTextContent('unknown');
    expect(brokerage).not.toHaveTextContent('0.00');
    for (const name of [/^Investments/, /^Off budget/, /^All accounts/]) {
      expect(screen.getByRole('link', { name })).toHaveTextContent('1 unknown');
    }
  });

  it('folds closed accounts away', async () => {
    renderList();
    const closed = await screen.findByRole('button', { name: /Closed/ });
    expect(closed).toHaveAttribute('aria-expanded', 'false');
    expect(closed).toHaveTextContent('1');
    expect(screen.queryByText('Fixture Old')).toBeNull();
  });

  it('says when the bank accounts could not be read', async () => {
    financialAccounts = { error: 'internal' };
    renderList();
    const list = within(await screen.findByTestId('account-list'));
    expect(await list.findByRole('alert')).toHaveTextContent(
      'Your bank accounts could not be read',
    );
  });

  it('leaves the room to the rows on a narrower window', async () => {
    window.innerWidth = 1000;
    renderList();
    expect(await screen.findByText('The rows')).toBeVisible();
    expect(screen.queryByTestId('account-list')).toBeNull();
  });
});
