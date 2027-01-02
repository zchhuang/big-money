import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import type { SyncedPrefs } from '@actual-app/core/types/prefs';
import { onlineManager } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';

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
let starting: Row[];
let totals: Row[];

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
let sourceRows: Array<{ account: string; imported_id: string }>;
let recent: unknown[];
let checks: Record<string, object>;

beforeEach(() => {
  localStorage.clear();
  starting = [
    { account: 'checking', date: '2016-10-01', amount: 100_000 },
    { account: 'loan', date: '2016-10-01', amount: -400_000 },
    { account: 'car', date: '2016-10-01', amount: 900_000 },
  ];
  totals = [
    ...starting,
    { account: 'checking', date: '2017-01-01', amount: 2_500 },
  ];
  sourceRows = [];
  recent = [];
  checks = {};
  replies = {
    'accounts-get': accounts,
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
    'tracking-budget-month': [],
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
    'financial-balance-check': args => {
      const { accountId } = args as { accountId: string };
      const check = checks[accountId];
      return check
        ? {
            pending: 0,
            openingWaiting: false,
            valuationWaiting: false,
            ...check,
          }
        : null;
    },
    // Each query is told by what it selects: its filters name the same
    // fields across queries (a bank row dated tomorrow counts in totals).
    query: args => {
      const selected = JSON.stringify(
        (args as { selectExpressions: unknown }).selectExpressions,
      );
      if (selected.includes('imported_id')) return { data: sourceRows };
      if (selected.includes('payee.name')) return { data: recent };
      if (selected.includes('"transfer_id"')) return { data: [] };
      if (selected.includes('$sum')) return { data: totals };
      return { data: starting };
    },
  });
});

function Landed() {
  const { pathname, search } = useLocation();
  return <p data-testid="landed">{pathname + search}</p>;
}

function Address() {
  return <p data-testid="address">{useLocation().search}</p>;
}

function renderPage(prefs: SyncedPrefs = {}, path = '/wealth') {
  const store = createTestAppStore();
  store.dispatch(mergeSyncedPrefs(prefs));
  render(
    <TestProviders store={store} queryClient={createTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/wealth" element={<WealthPage />} />
          <Route
            path="/wealth/made-of"
            element={<WealthPage view="made-of" />}
          />
          <Route path="/wealth/moved" element={<WealthPage view="moved" />} />
          <Route path="*" element={<Landed />} />
        </Routes>
        <Address />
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

  it('says which accounts a change does not count from its start', async () => {
    // Added on December 20, before the past 7 days and within the month before.
    starting.push({ account: 'broker', date: '2016-12-20', amount: 50_000 });
    totals.push(
      { account: 'broker', date: '2016-12-20', amount: 50_000 },
      { account: 'broker', date: '2016-12-28', amount: 1_000 },
    );
    renderPage();
    expect(await screen.findByTestId('change-range')).toHaveTextContent(
      '+35.00*',
    );
    expect(screen.getByTestId('change-week')).not.toHaveTextContent('*');
    expect(screen.getByRole('note')).toHaveTextContent(
      '* Counts these only from the day they were added: Fixture Brokerage (Dec 20, 2016).',
    );
  });

  it('marks only the class whose change starts after the others', async () => {
    // Added on December 28: within the past 7 days, and before this month.
    starting.push({ account: 'broker', date: '2016-12-28', amount: 50_000 });
    totals.push(
      { account: 'broker', date: '2016-12-28', amount: 50_000 },
      { account: 'broker', date: '2016-12-30', amount: 1_000 },
    );
    renderPage();
    const investments = await row('Assets', /^Investments/);
    expect(investments).not.toHaveTextContent('*');
    await userEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(await row('Assets', /^Investments/)).toHaveTextContent('+10.00*');
    expect(await row('Assets', /^Cash/)).not.toHaveTextContent('*');

    await userEvent.click(
      screen.getByRole('link', { name: "What it's made of" }),
    );
    const strip = await screen.findByRole('group', {
      name: 'Net worth and what it is made of',
    });
    expect(strip).toHaveTextContent('+10.00†');
    expect(strip).toHaveTextContent('+35.00†');
    expect(strip).not.toHaveTextContent('+25.00†');
    const note = '† Counts these only from the day they were added:';
    expect(screen.getByRole('note')).toHaveTextContent(
      `${note} Fixture Brokerage (Dec 28, 2016).`,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Month' }));
    expect(strip).not.toHaveTextContent('†');
    expect(screen.getByRole('note')).not.toHaveTextContent(note);
  });

  it('puts no mark on changes that count every account throughout', async () => {
    renderPage();
    expect(await screen.findByTestId('change-range')).not.toHaveTextContent(
      '*',
    );
    expect(screen.getByRole('note')).not.toHaveTextContent('the day they were');
  });

  it('reads the budget with no network, as it is all on this device', async () => {
    onlineManager.setOnline(false);
    try {
      renderPage();
      expect(await screen.findByTestId('net-worth')).toHaveTextContent(
        '6,025.00',
      );
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('asks nothing about an account kept out on purpose, and still says it is not counted', async () => {
    replies['financial-accounts-get'] = {
      data: [
        bankAccount('checking', 'bank'),
        { ...bankAccount(null, 'credit_card'), leftOut: true },
      ],
    };
    renderPage();
    const panel = await screen.findByRole('region', {
      name: 'Needs attention',
    });
    expect(panel).not.toHaveTextContent('not in this budget');
    expect(screen.getByRole('note')).toHaveTextContent(
      'Not counting 1 connected account that is not in this budget.',
    );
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

  it.each([
    ['envelope', 'envelope-budget-month', 2_500],
    ['tracking', 'tracking-budget-month', -2_500],
  ] as const)(
    'says a month has no budget rather than that all is well (%s)',
    async (budgetType, reply, negativeTotal) => {
      const cells = (budgeted: number, food: number) => [
        { name: 'budget201701!total-spent', value: -16_200 },
        { name: 'budget201701!total-budgeted', value: budgeted },
        { name: 'budget201701!leftover-food', value: food },
      ];
      // Spent from last month's money, past it, and with money taken out.
      for (const [budgeted, food] of [
        [0, 700],
        [0, -500],
        [negativeTotal, -500],
      ]) {
        replies[reply] = cells(budgeted, food);
        renderPage({ budgetType });
        const panel = await screen.findByRole('region', {
          name: 'January budget',
        });
        expect(panel).toHaveTextContent('162.00 spent');
        expect(panel).toHaveTextContent('No budget for January yet.');
        expect(panel).not.toHaveTextContent(/within its balance|Overspent/);
        cleanup();
      }
    },
  );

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

  it('offers to connect an account when there is nothing to add up', async () => {
    replies['accounts-get'] = [];
    replies['financial-accounts-get'] = { data: [] };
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
    ).toEqual([
      "−4,000*, not that month's balance",
      "−4,000*, not that month's balance",
      "−4,000*, not that month's balance",
      '−4,000',
    ]);
    const netWorth = within(strip).getByRole('group', { name: 'Net worth' });
    expect(netWorth).toHaveTextContent('1 unknown');
    expect(netWorth).toHaveTextContent('1 change unknown');
    expect(screen.getByRole('note')).toHaveTextContent(
      'Changes leave out Fixture Loan',
    );
    expect(screen.getByRole('note')).toHaveTextContent(
      "* Counts today's balance of Fixture Loan",
    );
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

  it('marks the months before every account counted in the table', async () => {
    const later = (entry: Row) =>
      entry.account === 'car' ? { ...entry, date: '2016-11-10' } : entry;
    starting = starting.map(later);
    totals = totals.map(later);
    renderPage({}, '/wealth/made-of');
    const table = await screen.findByRole('table', {
      name: 'Balances by month',
    });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map(header => header.textContent),
    ).toEqual(['Octpartial', 'Nov', 'Dec', 'Jan']);
  });

  // Every account below was filled by a bank, by what the budget holds.
  function bankFilled() {
    const opening = (account: string) => ({
      account,
      imported_id: `big-money:opening:bank-${account}`,
    });
    sourceRows = ['checking', 'broker', 'loan'].map(opening);
  }

  it.each(['network-failure', 'unauthorized', 'request-failed'])(
    'never calls a bank account empty when the account list fails: %s',
    async reason => {
      bankFilled();
      replies['financial-accounts-get'] = { error: reason };
      renderPage();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Your bank accounts could not be read',
      );
      const brokerage = await row('Assets', /Fixture Brokerage/);
      expect(brokerage).toHaveTextContent('unknown');
      expect(brokerage).not.toHaveTextContent('0.00');
      expect(brokerage).not.toHaveTextContent('by hand');
      // Only the car is surely known; the rest is counted as unknown.
      expect(screen.getByTestId('net-worth')).toHaveTextContent('9,000.00');
      expect(screen.getByTestId('net-worth-unknown')).toHaveTextContent(
        '3 unknown',
      );
    },
  );

  it('keeps a bank account out of every month when the account list fails', async () => {
    bankFilled();
    replies['financial-accounts-get'] = { error: 'network-failure' };
    renderPage({}, '/wealth/made-of');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your bank accounts could not be read',
    );
    // Only the car is surely known.
    expect(await row('Balances by month', /^Net worth/)).toHaveTextContent(
      '9,000',
    );
    expect(screen.getByRole('note')).toHaveTextContent(/Fixture Brokerage/);
    expect(screen.getByRole('note')).toHaveTextContent('balance unknown');
  });

  it('opens the portfolio from its investments, and from nothing else', async () => {
    renderPage({}, '/wealth/made-of');
    const table = await screen.findByRole('table', {
      name: 'Balances by month',
    });
    const links = within(table).getAllByRole('link');
    expect(
      links.map(link => [link.textContent, link.getAttribute('href')]),
    ).toEqual([['Investments', '/portfolio']]);
  });

  it('shows the change today, in seven days and this month', async () => {
    totals.push({ account: 'checking', date: '2016-12-28', amount: -700 });
    renderPage();
    expect(await screen.findByTestId('change-day')).toHaveTextContent(
      '+25.00today',
    );
    expect(screen.getByTestId('change-week')).toHaveTextContent(
      '+18.00past 7 days',
    );
    expect(screen.getByTestId('change-month')).toHaveTextContent(
      '+25.00this month',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Week' }));
    const assets = await row('Assets', /^Assets/);
    expect(assets).toHaveTextContent('past 7 days');
    expect(await row('Assets', /^Cash/)).toHaveTextContent('+18.00');
    // The chart's own week takes its place, so it shows once.
    await userEvent.click(screen.getByRole('button', { name: '1W' }));
    expect(screen.queryByTestId('change-week')).not.toBeInTheDocument();
    expect(screen.getByTestId('change-range')).toHaveTextContent('+18.00');
  });

  it('steps through what moved it by day and by week', async () => {
    totals.push({ account: 'checking', date: '2016-12-28', amount: -700 });
    renderPage({}, '/wealth/moved');
    await userEvent.click(await screen.findByRole('button', { name: 'Day' }));
    const change = screen.getByRole('group', { name: 'Change in net worth' });
    expect(screen.getByTestId('days-shown')).toHaveTextContent('Sun, Jan 1');
    expect(change).toHaveTextContent('+25.00');
    await userEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(change).toHaveTextContent('0.00');
    expect(screen.getByTestId('address')).toHaveTextContent(
      '?period=day&day=2016-12-31',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Back to today' }),
    );
    expect(screen.getByTestId('address')).toBeEmptyDOMElement();

    await userEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(screen.getByTestId('days-shown')).toHaveTextContent(
      'Dec 26 – Jan 1',
    );
    expect(change).toHaveTextContent('+18.00');
    expect(screen.getByRole('button', { name: 'Next week' })).toBeDisabled();
  });

  it('draws the last seven days one by one', async () => {
    renderPage({}, '/wealth/made-of');
    await userEvent.click(await screen.findByRole('button', { name: '1W' }));
    const table = await screen.findByRole('table', { name: 'Balances by day' });
    // A corner, then seven days.
    expect(within(table).getAllByRole('columnheader')).toHaveLength(7);
    expect(within(table).getByText('Dec 26')).toBeVisible();
  });

  it('explains a month, and calls unknown what it cannot', async () => {
    renderPage({}, '/wealth/moved');
    expect(
      await screen.findByRole('group', { name: 'Change in net worth' }),
    ).toHaveTextContent('+25.00');
    const table = 'Changes by account';
    expect(await row(table, /^Cash/)).toHaveTextContent(
      '1,000.00+25.001,025.00',
    );
    const loan = await row(table, /^Fixture Loan/);
    expect(loan).toHaveTextContent('unknown');
    expect(loan).toHaveTextContent('−4,000.00');
    const broker = await row(table, /^Fixture Brokerage/);
    expect(broker).toHaveTextContent('unknownunknownunknown');
    expect(await row(table, /^Net worth/)).toHaveTextContent('2 unknown');
    expect(screen.getByRole('note')).toHaveTextContent(
      'Changes leave out Fixture Loan',
    );
  });

  it('does not count an account added in the month as a gain', async () => {
    renderPage({}, '/wealth/moved');
    const back = await screen.findByRole('button', { name: 'Previous month' });
    for (let step = 0; step < 3; step++) await userEvent.click(back);
    expect(screen.getByTestId('over-time-month')).toHaveTextContent(
      'October 2016',
    );
    expect(back).toBeDisabled();
    expect(
      screen.getByRole('group', { name: 'Change in net worth' }),
    ).toHaveTextContent('0.00');
    expect(await row('Changes by account', /^First counted/)).toHaveTextContent(
      '+6,000.00',
    );
  });

  it('opens on the month in the address, and keeps it there', async () => {
    renderPage({}, '/wealth/moved?month=2016-11');
    expect(await screen.findByTestId('over-time-month')).toHaveTextContent(
      'November 2016',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Previous month' }),
    );
    expect(screen.getByTestId('address')).toHaveTextContent('?month=2016-10');
    await userEvent.click(
      screen.getByRole('button', { name: 'Back to this month' }),
    );
    expect(screen.getByTestId('over-time-month')).toHaveTextContent(
      'January 2017',
    );
    expect(screen.getByTestId('address')).toBeEmptyDOMElement();
  });

  it.each(['2031-01', '1999-01', '2016-13', 'soon'])(
    'shows this month when the address asks for %s',
    async month => {
      renderPage({}, `/wealth/moved?month=${month}`);
      expect(await screen.findByTestId('over-time-month')).toHaveTextContent(
        'January 2017',
      );
    },
  );

  it('calls a difference between two links of one account unexplained', async () => {
    replies['financial-accounts-get'] = {
      data: [
        { ...bankAccount('checking', 'bank'), supersededBy: 'bank-car' },
        bankAccount('car', 'bank'),
      ],
    };
    const again = { account: 'car', date: '2016-12-10', amount: 120_000 };
    starting = [starting[0], again];
    totals = [starting[0], again];
    renderPage({}, '/wealth/moved?month=2016-12');
    const table = 'Changes by account';
    expect(await row(table, /^Unexplained/)).toHaveTextContent('+200.00');
    expect(await row(table, /^Fixture Car/)).toHaveTextContent(
      '1,000.000.001,200.00',
    );
    expect(
      screen.queryByRole('row', { name: /^First counted/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(
      'Unexplained: Fixture Car was linked again',
    );
  });

  it.each([
    ['bank-connections-get', 'Your connections could not be read'],
    ['portfolio-overview-get', 'Your holdings could not be read'],
  ])('keeps the rest when only %s fails', async (call, says) => {
    replies[call] = { error: 'network-failure' };
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(says);
    expect(screen.getByTestId('net-worth')).toHaveTextContent('6,025.00');
    expect(await row('Assets', /Fixture Brokerage/)).toHaveTextContent(
      'unknown',
    );
    expect(screen.queryByText('! disconnected')).not.toBeInTheDocument();
  });

  it('counts the budget when the bank disagrees, and shows both', async () => {
    checks = {
      checking: {
        asOf: '2016-12-28T12:00:00Z',
        bankBalance: 400_000,
        difference: -297_500,
      },
    };
    renderPage();
    expect(await row('Assets', /Fixture Checking/)).toHaveTextContent(
      '1,025.00',
    );
    const panel = screen.getByRole('region', { name: 'Needs attention' });
    expect(panel).toHaveTextContent(
      'Fixture Checking holds 1,025.00 here. The bank said 4,000.00 on Dec 28. The budget counts.',
    );
  });

  it.each(['/wealth', '/wealth/made-of', '/wealth/moved'])(
    'says on %s that an account counts from a bank reading',
    async path => {
      replies['bank-connections-get'] = {
        data: [
          {
            provider: 'plaid',
            connectionId: 'item-1',
            institution: { id: null, name: 'Fixture Bank' },
            health: { state: 'healthy', action: null, lastSuccessAt: null },
          },
        ],
      };
      checks = {
        broker: {
          asOf: '2016-12-30T12:00:00Z',
          bankBalance: 700_000,
          difference: -700_000,
        },
      };
      renderPage({}, path);
      expect(await screen.findByRole('note')).toHaveTextContent(
        'Fixture Brokerage counts from Dec 30, the last bank reading',
      );
    },
  );

  it('lists a paycheck both links brought in once', async () => {
    replies['financial-accounts-get'] = {
      data: [
        { ...bankAccount('checking', 'bank'), supersededBy: 'bank-car' },
        bankAccount('car', 'bank'),
      ],
    };
    const pay = {
      date: '2016-12-30',
      amount: 210_000,
      notes: null,
      start: false,
      isParent: false,
      parentId: null,
    };
    recent = [
      { ...pay, id: 'p1', account: 'checking', payee: 'Fixture Payroll' },
      { ...pay, id: 'p2', account: 'car', payee: 'Fixture Payroll' },
    ];
    renderPage();
    const panel = await screen.findByRole('region', { name: 'Recent changes' });
    expect(await within(panel).findAllByText(/Fixture Payroll/)).toHaveLength(
      1,
    );
    expect(panel).toHaveTextContent('Fixture Car');
  });

  it('points to mapping when bank accounts are connected but none is here', async () => {
    replies['accounts-get'] = [];
    renderPage();
    expect(
      await screen.findByText(/1 connected account is not in this budget/),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole('button', { name: 'Choose where they go' }),
    );
    expect(await screen.findByTestId('landed')).toHaveTextContent(
      '/connections',
    );
  });

  it('keeps net worth out of the chart name in privacy mode', async () => {
    renderPage({ isPrivacyEnabled: 'true' });
    const chart = await screen.findByRole('group', {
      name: /^Net worth since/,
    });
    expect(chart).not.toHaveAccessibleName(/6,025/);
  });
});
