import { MemoryRouter, Route, Routes } from 'react-router';

import type {
  SetupPlan,
  SetupResult,
} from '@actual-app/core/shared/suggested-budget/models';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';

import { BudgetSetupPage } from './BudgetSetupPage';

// The real page, hooks and calculation over the real client connection; a
// fake backend answers for the budget's engine, and stands in for
// `budget/setup` until its handler is built (track T2). Every name and figure
// is invented. Tests run on 2017-01-01, so January 2017 is set up.
const setHandlers = installFakeBackend();

const categories = [
  { id: 'rent', name: 'Rent', group: 'living' },
  { id: 'car', name: 'Car', group: 'living' },
  { id: 'insurance', name: 'Insurance', group: 'living' },
  { id: 'investing', name: 'Investing', group: 'living' },
];

let transactions: unknown[];
let plans: SetupPlan[];
let answer: SetupResult;

function spend(
  date: string,
  category: string,
  spent: number,
  payee: string | null = null,
  payeeName: string | null = null,
) {
  return {
    id: `${date}-${category}`,
    date,
    amount: -spent * 100,
    account: 'checking',
    category,
    payee,
    payeeName,
    schedule: null,
    transferId: null,
    isStartingBalance: false,
  };
}

/** From `first`, every month of 2016: rent, the car, and three lumps. */
function year(first = 1) {
  const months = Array.from(
    { length: 13 - first },
    (_, index) => `2016-${String(first + index).padStart(2, '0')}`,
  );
  return [
    {
      ...spend(`${months[0]}-01`, 'rent', -5_000),
      id: 'opening',
      category: null,
      isStartingBalance: true,
    },
    ...months.flatMap(month => [
      spend(`${month}-02`, 'rent', 1_200),
      spend(`${month}-14`, 'car', 60),
    ]),
    spend('2016-10-21', 'car', 840, 'garage', 'Fixture Garage'),
    spend('2016-03-11', 'insurance', 1_140, 'insurer', 'Fixture Insurer'),
    {
      ...spend('2016-08-15', 'investing', 5_000, 'to-broker', ''),
      // As the history query reads it from the payee's account.
      isToOffBudget: true,
    },
  ].filter(({ date }) => date >= months[0]);
}

beforeEach(() => {
  localStorage.clear();
  transactions = year();
  plans = [];
  answer = {
    error: null,
    groupId: 'outside',
    oneOffCategory: 'one-offs',
    movedCategory: 'moved',
  };
  const month = (args: unknown) => {
    const sheet = `budget${(args as { month: string }).month.replace('-', '')}`;
    return categories.flatMap(({ id }) => [
      { name: `${sheet}!budget-${id}`, value: 0 },
      { name: `${sheet}!leftover-${id}`, value: 0 },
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
    'budget/setup': args => {
      plans.push(args as SetupPlan);
      return answer;
    },
    'accounts-get': () => [
      { id: 'checking', name: 'Fixture Checking', offbudget: 0, closed: 0 },
      { id: 'broker', name: 'Fixture Brokerage', offbudget: 1, closed: 0 },
    ],
    'payees-get': () => [
      { id: 'to-broker', name: '', transfer_acct: 'broker' },
      { id: 'garage', name: 'Fixture Garage' },
      { id: 'insurer', name: 'Fixture Insurer' },
    ],
    'schedule/get-created-dates': () => ({}),
    query: args => {
      const { table, selectExpressions } = args as {
        table: string;
        selectExpressions: unknown[];
      };
      const isHistory = JSON.stringify(selectExpressions).includes(
        'starting_balance_flag',
      );
      return {
        data: table !== 'schedules' && isHistory ? transactions : [],
        dependencies: [table],
      };
    },
  });
});

function renderPage() {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter initialEntries={['/budget/setup']}>
        <Routes>
          <Route path="/budget/setup" element={<BudgetSetupPage />} />
          <Route path="/budget" element={<p>The budget</p>} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

const next = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }));
const choices = (payee: string) =>
  within(screen.getByRole('group', { name: `What ${payee} is` }));
/** Once Look back is shown, on to Sort. */
async function toSort() {
  await userEvent.click(
    await screen.findByRole('button', { name: 'Sort the payments' }),
  );
}
const amount = (name: string) =>
  screen.getByRole('textbox', { name: `Amount for ${name}` });

describe('BudgetSetupPage', () => {
  it('looks back over twelve months, then sorts with nothing chosen', async () => {
    renderPage();
    expect(
      await screen.findByRole('list', { name: 'Spending by month' }),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByRole('list', { name: 'Spending by month' }),
      ).getAllByRole('listitem'),
    ).toHaveLength(12);
    expect(screen.getByRole('navigation', { name: 'Steps' })).toHaveTextContent(
      '1Look back2Sort3Amounts4Set up',
    );

    await next('Sort the payments');
    expect(
      screen.getByRole('heading', { name: '3 of 3 left to sort' }),
    ).toBeInTheDocument();
    for (const payee of [
      'Fixture Brokerage',
      'Fixture Insurer',
      'Fixture Garage',
    ]) {
      for (const button of choices(payee).getAllByRole('button')) {
        expect(button).toHaveAttribute('aria-pressed', 'false');
      }
    }
    // The suggestion is marked, not chosen.
    expect(
      choices('Fixture Garage').getByRole('button', {
        name: 'One-off, suggested',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('14× a usual Car month', { exact: false }),
    ).toBeInTheDocument();
  });

  it('works a usual month out from the window chosen', async () => {
    renderPage();
    const window = await screen.findByRole('group', {
      name: 'A usual month from the last',
    });
    expect(
      within(window).getByRole('button', { name: '6 months' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(
      within(window).getByRole('button', { name: '12 months' }),
    );
    expect(
      screen.getByText(/worked out from the last 12 months/),
    ).toBeInTheDocument();
    await next('Sort the payments');
    await userEvent.click(
      choices('Fixture Garage').getByRole('button', { name: 'Usual' }),
    );
    await next('Amounts');
    // (11 × 60 + 900) / 12 = 130, plus 10%, up to a multiple of 5.
    expect(amount('Car')).toHaveValue('145.00');
  });

  it('changes the amounts and reasons as payments are sorted', async () => {
    renderPage();
    await toSort();
    await next('Amounts');
    expect(amount('Car')).toHaveValue('60.00');
    expect(amount('Insurance')).toHaveValue('95.00');
    expect(amount('Investing')).toHaveValue('0.00');

    await next('Back');
    await userEvent.click(
      choices('Fixture Garage').getByRole('button', { name: 'Usual' }),
    );
    await userEvent.click(
      choices('Fixture Insurer').getByRole('button', { name: 'One-off' }),
    );
    await next('Amounts');
    // (5 × 60 + 900) / 6 = 200, plus 10%; the premium is no longer spread.
    expect(amount('Car')).toHaveValue('220.00');
    expect(amount('Insurance')).toHaveValue('0.00');
    expect(
      screen.getByRole('button', {
        name: /^Car\s*Average of 6 months, plus 10%$/,
      }),
    ).toBeInTheDocument();
  });

  it('writes the chosen plan in one press, moving nothing unless ticked', async () => {
    renderPage();
    await toSort();
    await next('Take the suggestions for the 3 left');
    expect(
      screen.getByRole('heading', { name: 'All sorted' }),
    ).toBeInTheDocument();
    await next('Amounts');
    await next('Review the change');

    const box = screen.getByRole('checkbox', {
      name: /Also move the 2 past payments into Outside the month/,
    });
    expect(box).not.toBeChecked();
    expect(plans).toEqual([]);
    await next('Set up budget');

    expect(plans).toHaveLength(1);
    const [plan] = plans;
    expect(plan.month).toBe('2017-01');
    expect(plan.moveExisting).toBe(false);
    expect(plan.choices).toEqual(
      expect.arrayContaining([
        { transactionId: '2016-08-15-investing', kind: 'moved' },
        { transactionId: '2016-03-11-insurance', kind: 'yearly' },
        { transactionId: '2016-10-21-car', kind: 'oneOff' },
      ]),
    );
    expect(plan.yearly).toEqual([
      {
        transactionId: '2016-03-11-insurance',
        payee: 'insurer',
        category: 'insurance',
        amount: 114_000,
        nextDate: '2017-03-11',
      },
    ]);
    expect(plan.amounts).toEqual(
      expect.arrayContaining([
        { category: 'rent', amount: 120_000, was: 0 },
        { category: 'car', amount: 6_000, was: 0 },
        { category: 'insurance', amount: 9_500, was: 0 },
      ]),
    );
    expect(
      await screen.findByRole('heading', {
        name: 'Budget set up for January 2017',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('moves past one-offs only when the box is ticked', async () => {
    renderPage();
    await toSort();
    await next('Take the suggestions for the 3 left');
    await next('Amounts');
    await next('Review the change');
    await userEvent.click(
      screen.getByRole('checkbox', { name: /Also move the 2 past payments/ }),
    );
    await next('Set up budget');
    expect(plans.map(({ moveExisting }) => moveExisting)).toEqual([true]);
  });

  it('says so and writes nothing more when the budget changed', async () => {
    answer = { error: 'changed' };
    renderPage();
    await toSort();
    await next('Amounts');
    await next('Review the change');
    await next('Set up budget');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your budget changed in the meantime. Look again, then confirm.',
    );
    expect(
      screen.queryByRole('heading', { name: /Budget set up/ }),
    ).not.toBeInTheDocument();
  });

  it('skips Sort with under three full months', async () => {
    transactions = year(11);
    renderPage();
    expect(
      await screen.findByRole('heading', { name: 'Two full months to go by' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Steps' })).toHaveTextContent(
      '1Look back2Amounts3Set up',
    );
    await next('Amounts');
    expect(amount('Rent')).toHaveValue('1,200.00');
  });
});
