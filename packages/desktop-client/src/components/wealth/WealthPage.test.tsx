import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';

import { WealthPage } from './WealthPage';

// The real page, hooks and model over the real client connection; a fake
// backend answers for the budget's engine. Every name and figure is invented.
// Tests run on 2017-01-01.
const setHandlers = installFakeBackend();

type Row = { account: string; date: string; amount: number };
const accounts = [
  { id: 'checking', name: 'Fixture Checking', offbudget: 0, closed: 0 },
  { id: 'broker', name: 'Fixture Brokerage', offbudget: 1, closed: 0 },
  { id: 'loan', name: 'Fixture Loan', offbudget: 1, closed: 0 },
  { id: 'car', name: 'Fixture Car', offbudget: 1, closed: 0 },
];
const starting: Row[] = [
  { account: 'checking', date: '2016-10-01', amount: 100_000 },
  { account: 'loan', date: '2016-10-01', amount: -400_000 },
  { account: 'car', date: '2016-10-01', amount: 900_000 },
];
const totals: Row[] = [
  ...starting,
  { account: 'checking', date: '2017-01-01', amount: 2_500 },
];

function bankAccount(actualAccountId: string | null, type: string) {
  return {
    id: `bank-${actualAccountId}`,
    name: 'Fixture',
    type,
    actualAccountId,
    connections: [{ provider: 'plaid', connectionId: 'item-1' }],
    collections: [],
  };
}

let replies: Record<string, unknown>;

beforeEach(() => {
  replies = {
    'accounts-get': accounts,
    'financial-balance-check': null,
    'financial-accounts-get': {
      data: [
        bankAccount('checking', 'bank'),
        bankAccount('broker', 'investment'),
        bankAccount('loan', 'loan'),
        bankAccount(null, 'credit_card'),
      ],
    },
    'bank-connections-get': {
      data: [
        {
          provider: 'plaid',
          connectionId: 'item-1',
          institution: { id: null, name: 'Fixture Bank' },
          health: {
            state: 'action_needed',
            action: 'reauthorize',
            lastSuccessAt: null,
          },
        },
      ],
    },
    'portfolio-overview-get': { error: 'financial-not-configured' },
    'categorization-queue': { items: [{}, {}], undo: null },
    'envelope-budget-month': [
      { name: 'budget201701!total-spent', value: -16_200 },
      { name: 'budget201701!total-budgeted', value: -30_300 },
      { name: 'budget201701!leftover-food', value: -500 },
      { name: 'budget201701!leftover-fun', value: 700 },
    ],
    'get-categories': {
      grouped: [],
      list: [
        { id: 'food', name: 'Food' },
        { id: 'fun', name: 'Fun' },
      ],
    },
  };
  const answers = (name: string) => [name, () => replies[name]] as const;
  setHandlers({
    ...Object.fromEntries(Object.keys(replies).map(answers)),
    query: args => {
      const query = JSON.stringify(args);
      if (query.includes('transfer_id')) return { data: [] };
      if (query.includes('imported_id')) return { data: [] };
      return { data: query.includes('starting_balance') ? starting : totals };
    },
  });
});

function Landed() {
  const { pathname, search } = useLocation();
  return <p data-testid="landed">{pathname + search}</p>;
}

function renderPage(path = '/wealth') {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/wealth" element={<WealthPage />} />
          <Route
            path="/wealth/made-of"
            element={<WealthPage view="made-of" />}
          />
          <Route path="*" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

async function row(table: string, name: RegExp) {
  return within(await screen.findByRole('table', { name: table })).getByRole(
    'row',
    { name },
  );
}

describe('WealthPage', () => {
  it('adds up what is known and names what is not', async () => {
    renderPage();
    // 1,025.00 + 9,000.00 − 4,000.00; the brokerage was never read.
    expect(await screen.findByTestId('net-worth')).toHaveTextContent(
      '6,025.00',
    );
    const brokerage = await row('Assets', /Fixture Brokerage/);
    expect(brokerage).toHaveTextContent(/unknown/);
    expect(brokerage).not.toHaveTextContent('0.00');
    expect(await row('Assets', /^Assets/)).toHaveTextContent('1 unknown');
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent(
      'Not counting Fixture Brokerage: balance unknown.',
    );
    expect(note).toHaveTextContent(
      'Not counting 1 connected account that is not in this budget.',
    );
    expect(note).toHaveTextContent('Changes leave out Fixture Loan');
    expect(await row('Liabilities', /^Loans/)).toHaveTextContent(/unknown/);
  });

  it('lists what needs the person, with the sign-in as the one primary step', async () => {
    renderPage();
    const panel = await screen.findByRole('region', {
      name: 'Needs attention',
    });
    expect(panel).toHaveTextContent('! login expired');
    expect(panel).toHaveTextContent(
      '1 connected account is not in this budget',
    );
    expect(
      await within(panel).findByText('2 transactions to review'),
    ).toBeVisible();
    expect(panel).toHaveTextContent('Fixture Car last updated Oct 1');

    await userEvent.click(
      within(panel).getByRole('button', { name: 'Reconnect' }),
    );
    expect(await screen.findByTestId('landed')).toHaveTextContent(
      '/connections?connection=item-1',
    );
  });

  it('asks about two accounts that may be one, and counts both', async () => {
    replies['financial-accounts-get'] = {
      data: [
        { ...bankAccount('checking', 'bank'), maybeSameAs: ['bank-car'] },
        { ...bankAccount('car', 'bank'), maybeSameAs: ['bank-checking'] },
      ],
    };
    renderPage();
    const panel = await screen.findByRole('region', {
      name: 'Needs attention',
    });
    expect(
      within(panel).getAllByText(
        'Fixture Car and Fixture Checking may be one bank account. Both are counted; close one if they are.',
      ),
    ).toHaveLength(1);
    expect(screen.getByTestId('net-worth')).toHaveTextContent('6,025.00');
  });

  it('shows the month against its budget and what ran over', async () => {
    renderPage();
    const panel = await screen.findByRole('region', { name: 'January budget' });
    expect(panel).toHaveTextContent('162.00 of 303.00');
    expect(panel).toHaveTextContent('Overspent: Food');
    expect(panel).not.toHaveTextContent('Fun');
  });

  it('works from the budget alone without a bank server', async () => {
    const error = { error: 'financial-not-configured' };
    replies['financial-accounts-get'] = error;
    replies['bank-connections-get'] = { error: 'plaid-not-configured' };
    renderPage();
    expect(await screen.findByTestId('net-worth')).toHaveTextContent(
      '6,025.00',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says so when the connections could not be read, and keeps the figures', async () => {
    replies['bank-connections-get'] = { error: 'network-failure' };
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not reach the server.',
    );
    expect(screen.getByTestId('net-worth')).toHaveTextContent('6,025.00');
  });

  it('offers to connect an account when there is nothing to add up', async () => {
    replies['accounts-get'] = [];
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Connect an account' }),
    );
    expect(await screen.findByTestId('landed')).toHaveTextContent(
      '/connections',
    );
  });

  it('shows what it is made of, with unknown for what was never read', async () => {
    renderPage();
    await userEvent.click(
      await screen.findByRole('link', { name: "What it's made of" }),
    );
    const strip = await screen.findByRole('group', {
      name: 'Net worth and what it is made of',
    });
    expect(
      within(strip).getByRole('group', { name: 'Net worth' }),
    ).toHaveTextContent('6,025.00');
    const investments = within(strip).getByRole('group', {
      name: 'Investments',
    });
    expect(investments).toHaveTextContent('unknown');
    expect(investments).not.toHaveTextContent('0.00');

    const loans = await row('Balances by month', /^Loans/);
    expect(
      within(loans)
        .getAllByRole('cell')
        .map(cell => cell.textContent),
    ).toEqual(['−4,000', '−4,000', '−4,000', '−4,000']);
    expect(await row('Balances by month', /^Investments/)).toHaveTextContent(
      'unknown',
    );
    expect(await row('Balances by month', /^Net worth/)).toHaveTextContent(
      '6,025',
    );
    expect(screen.getByRole('note')).toHaveTextContent(
      'Not counting Fixture Brokerage: balance unknown.',
    );
  });
});
