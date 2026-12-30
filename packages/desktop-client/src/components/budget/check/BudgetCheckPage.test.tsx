import { MemoryRouter } from 'react-router';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';

import { BudgetCheckPage } from './BudgetCheckPage';

// The real page, hooks and model over the real client connection; a fake
// backend answers for the budget's engine. Every name and figure is invented.
// Tests run on 2017-01-01.
const setHandlers = installFakeBackend();

const groups = [
  {
    id: 'food',
    name: 'Fixture Food',
    categories: [
      { id: 'groceries', name: 'Groceries', group: 'food' },
      { id: 'coffee', name: 'Coffee', group: 'food' },
    ],
  },
];

/** What January has budgeted for each category; the months before had 100. */
let january: number;
let filled: unknown[];

/** Groceries go over their 100 every month; coffee never does. */
function cells(month: string) {
  const isNow = month >= '2017-01';
  const budget = isNow ? january : 10_000;
  const sheet = `budget${month.replace('-', '')}`;
  return Object.entries({
    'total-spent': isNow ? 0 : -21_000,
    'total-budgeted': 0 - budget * 2,
    'total-income': 50_000,
    'sum-amount-groceries': isNow ? 0 : -12_000,
    'budget-groceries': budget,
    'sum-amount-coffee': isNow ? 0 : -9_000,
    'budget-coffee': budget,
  }).map(([name, value]) => ({ name: `${sheet}!${name}`, value }));
}

beforeEach(() => {
  localStorage.clear();
  january = 10_000;
  filled = [];
  setHandlers({
    'get-budget-bounds': () => ({ start: '2016-01', end: '2017-12' }),
    'get-categories': () => ({
      grouped: groups,
      list: groups.flatMap(group => group.categories),
    }),
    'envelope-budget-month': args => cells((args as { month: string }).month),
    'budget/copy-previous-month': args => {
      filled.push(args);
      return null;
    },
    'payees-get': () => [],
    'accounts-get': () => [],
    query: args => ({
      data: [],
      dependencies: [(args as { table: string }).table],
    }),
  });
});

function renderPage() {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={['/budget/check']}>
        <BudgetCheckPage />
      </MemoryRouter>
    </TestProviders>,
  );
}

describe('BudgetCheckPage', () => {
  it('says which budgets do not fit, and what would', async () => {
    renderPage();
    expect(await screen.findByTestId('check-answer')).toHaveTextContent(
      "1 of 2 budgets doesn't match how you spend. The other one is fine.",
    );
    expect(
      screen.getByRole('button', { name: 'Set the suggested budget' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Fill the month/ }),
    ).not.toBeInTheDocument();
  });

  it('judges no budget of a month that has none yet, and offers to fill it', async () => {
    january = 0;
    renderPage();
    const answer = await screen.findByTestId('check-answer');
    expect(answer).toHaveTextContent('No budget for January');
    expect(answer).not.toHaveTextContent(/fine|match/);
    // Setting one or two of them would pass for the whole month's budget.
    expect(
      screen.queryByRole('button', { name: /suggested budget/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Set up from your spending' }),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: /Fill the month/ }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: /Copy last month/ }),
    );
    await vi.waitFor(() => expect(filled).toEqual([{ month: '2017-01' }]));
  });
});
