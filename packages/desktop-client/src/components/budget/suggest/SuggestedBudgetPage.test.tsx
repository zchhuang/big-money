import { MemoryRouter, Route, Routes } from 'react-router';

import { onlineManager } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';

import { SuggestedBudgetPage } from './SuggestedBudgetPage';

// The real page, hooks and calculation over the real client connection; a fake
// backend answers for the budget's engine. Every name and figure is invented.
// Tests run on 2017-01-01.
const setHandlers = installFakeBackend();

const categories = [
  { id: 'rent', name: 'Rent', group: 'living' },
  { id: 'food', name: 'Food', group: 'living' },
  { id: 'dining', name: 'Dining', group: 'living' },
];
const MONTHS = ['2016-09', '2016-10', '2016-11', '2016-12'];

let transactions: unknown[];
let schedules: unknown[];
let budgeted: Record<string, number>;
let applied: unknown[];
let answer: { error: 'changed' } | null;
let canRead: (table: string) => boolean;

function spend(date: string, category: string | null, spent: number) {
  return {
    id: `${date}-${category}-${spent}`,
    date,
    amount: -spent * 100,
    account: 'checking',
    category,
    payee: null,
    payeeName: null,
    schedule: null,
    transferId: null,
    isStartingBalance: false,
  };
}

/** Four full months: rent 1,200, food about 250 and dining about 100. */
function fourMonths() {
  return [
    { ...spend('2016-09-01', null, -3_000), isStartingBalance: true },
    ...MONTHS.map(month => spend(`${month}-02`, 'rent', 1_200)),
    ...[250, 260, 240, 250].flatMap((total, index) => [
      spend(`${MONTHS[index]}-08`, 'food', total / 2),
      spend(`${MONTHS[index]}-20`, 'food', total / 2),
    ]),
    ...[90, 110, 100, 100].flatMap((total, index) => [
      spend(`${MONTHS[index]}-11`, 'dining', total / 2),
      spend(`${MONTHS[index]}-25`, 'dining', total / 2),
    ]),
  ];
}

const initialWidth = window.innerWidth;

beforeEach(() => {
  localStorage.clear();
  transactions = fourMonths();
  schedules = [];
  budgeted = {};
  applied = [];
  answer = null;
  canRead = () => true;
  const month = (args: unknown) => {
    const sheet = `budget${(args as { month: string }).month.replace('-', '')}`;
    return categories.flatMap(({ id }) => [
      { name: `${sheet}!budget-${id}`, value: budgeted[id] ?? 0 },
      { name: `${sheet}!leftover-${id}`, value: budgeted[id] ?? 0 },
      { name: `${sheet}!sum-amount-${id}`, value: 0 },
    ]);
  };
  setHandlers({
    'get-budget-bounds': () => ({ start: '2016-01', end: '2017-12' }),
    'get-categories': () => ({
      grouped: [{ id: 'living', name: 'Living', categories }],
      list: categories,
    }),
    'envelope-budget-month': month,
    'tracking-budget-month': month,
    'budget/set-amounts': args => {
      applied.push(args);
      return answer;
    },
    'accounts-get': () => [
      { id: 'checking', name: 'Fixture Checking', offbudget: 0, closed: 0 },
    ],
    'payees-get': () => [],
    'schedule/get-created-dates': () => ({}),
    query: args => {
      const { table, selectExpressions } = args as {
        table: string;
        selectExpressions: unknown[];
      };
      if (!canRead(table)) return undefined;
      const isHistory = JSON.stringify(selectExpressions).includes(
        'starting_balance_flag',
      );
      return {
        data: table === 'schedules' ? schedules : isHistory ? transactions : [],
        dependencies: [table],
      };
    },
  });
});

afterEach(() => {
  onlineManager.setOnline(true);
  window.innerWidth = initialWidth;
});

function renderPage() {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={['/budget/suggest']}>
        <Routes>
          <Route path="/budget/suggest" element={<SuggestedBudgetPage />} />
          <Route path="/budget" element={<p>The budget</p>} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

const tick = (name: string) =>
  screen.findByRole('checkbox', { name: `Budget ${name}` });
const amount = (name: string) =>
  screen.findByRole('textbox', { name: `Amount for ${name}` });
const applyButton = (count: number) =>
  screen.findByRole('button', { name: `Budget ${count} categories` });

describe('SuggestedBudgetPage', () => {
  it('budgets what is ticked, with what was typed, only once confirmed', async () => {
    // It is all on this device.
    onlineManager.setOnline(false);
    renderPage();
    expect(await amount('Rent')).toHaveValue('1,200.00');
    // 250 a month and 10% more.
    expect(await amount('Food')).toHaveValue('275.00');
    await userEvent.click(await tick('Dining'));
    await userEvent.clear(await amount('Food'));
    await userEvent.type(await amount('Food'), '300{Enter}');
    expect(applied).toEqual([]);

    await userEvent.click(await applyButton(2));
    expect(await screen.findByText('The budget')).toBeVisible();
    expect(applied).toEqual([
      {
        month: '2017-01',
        amounts: [
          { category: 'rent', amount: 120_000, was: 0 },
          { category: 'food', amount: 30_000, was: 0 },
        ],
      },
    ]);
  });

  it('leaves a category that has a budget alone until it is ticked', async () => {
    budgeted = { food: 20_000 };
    renderPage();
    expect(await tick('Food')).not.toBeChecked();
    const row = () => screen.getByRole('checkbox', { name: 'Budget Food' });
    const item = row().closest('li')!;
    expect(item).toHaveTextContent('Already has 200, which stays');
    await applyButton(2);
    await userEvent.click(row());
    expect(item).toHaveTextContent('Replaces 200');
    await userEvent.click(await applyButton(3));
    expect(applied).toEqual([
      expect.objectContaining({
        amounts: expect.arrayContaining([
          { category: 'food', amount: 27_500, was: 20_000 },
        ]),
      }),
    ]);
  });

  it('says what it left out of a category that is otherwise the same', async () => {
    transactions.push(spend('2016-10-15', 'rent', 840));
    renderPage();
    const item = (await tick('Rent')).closest('li')!;
    expect(item).toHaveTextContent(
      'The same every month, besides 840 of unusual purchases',
    );
    expect(await amount('Rent')).toHaveValue('1,200.00');
    expect(
      screen.getByText(/leaving out one unusual purchase/),
    ).toBeInTheDocument();
  });

  it('stays, and says so, when the budget changed in the meantime', async () => {
    answer = { error: 'changed' };
    renderPage();
    await userEvent.click(await applyButton(3));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your budget changed in the meantime',
    );
    expect(screen.queryByText('The budget')).toBeNull();
  });

  it('ticks nothing but scheduled payments after one full month', async () => {
    transactions = [
      { ...spend('2016-11-10', null, -3_000), isStartingBalance: true },
      spend('2016-11-20', 'food', 90),
      spend('2016-12-08', 'food', 250),
      spend('2016-12-09', 'rent', 1_200),
    ];
    schedules = [
      {
        id: 'rent-bill',
        name: 'Fixture Rent',
        next_date: '2017-01-05',
        completed: false,
        posts_transaction: false,
        _payee: null,
        _account: 'checking',
        _amount: -130_000,
        _amountOp: 'is',
        _date: { frequency: 'monthly', start: '2017-01-05' },
        _conditions: [],
        _actions: [{ op: 'set', field: 'category', value: 'rent' }],
      },
    ];
    renderPage();
    expect(
      await screen.findByText('One full month to go by: December'),
    ).toBeVisible();
    expect(await tick('Rent')).toBeChecked();
    expect(await amount('Rent')).toHaveValue('1,300.00');
    expect(await tick('Food')).not.toBeChecked();
    expect(
      screen.getByRole('button', { name: 'Budget one category' }),
    ).toBeEnabled();
    const basis = screen.getByRole('region', { name: 'What this is based on' });
    expect(basis).toHaveTextContent('November is left out');
    expect(basis).toHaveTextContent('Fixture Checking starts on November 10');
  });

  it('offers nothing to apply without any history', async () => {
    transactions = [];
    renderPage();
    expect(await screen.findByText('No full month to go by yet')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Budget/ })).toBeNull();
  });

  it('links spending that has no category to Review', async () => {
    transactions.push(
      spend('2016-10-12', null, 300),
      spend('2016-11-12', null, 100),
    );
    renderPage();
    const basis = await screen.findByRole('region', {
      name: 'What this is based on',
    });
    expect(basis).toHaveTextContent('About 100 a month has no category');
    expect(
      within(basis).getByRole('link', { name: 'Review 2 transactions' }),
    ).toHaveAttribute('href', '/review');
  });

  it('says that no bill is counted when schedules cannot be read', async () => {
    canRead = table => table !== 'schedules';
    renderPage();
    expect(
      await screen.findByText('Scheduled payments could not be read'),
    ).toBeVisible();
    expect(await amount('Food')).toHaveValue('275.00');
  });
});
