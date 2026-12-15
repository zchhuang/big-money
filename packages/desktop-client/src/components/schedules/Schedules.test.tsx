import { MemoryRouter } from 'react-router';

import type { DiscoverScheduleEntity } from '@actual-app/core/types/models';
import { onlineManager } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';

import { Schedules } from './index';

// The real page over the real client connection; a fake backend answers for
// the budget's engine. Every name and figure is invented. Tests run on
// 2017-01-01.
const setHandlers = installFakeBackend();

function schedule(id: string, next_date: string, amount: number | null) {
  return {
    id,
    name: `Fixture ${id}`,
    next_date,
    completed: false,
    posts_transaction: false,
    _payee: `payee-${id}`,
    _account: 'checking',
    _amount: amount,
    _amountOp: 'is',
    _date: { frequency: 'monthly', start: next_date },
    _conditions: [],
  };
}

const suggestion = {
  id: 'found',
  account: 'checking',
  payee: 'payee-found',
  date: { frequency: 'monthly', start: '2016-12-03' },
  amount: -999,
  _conditions: [{ field: 'amount', op: 'is', value: -999 }],
  evidence: {
    transactionCount: 4,
    firstDate: '2016-09-03',
    lastDate: '2016-12-03',
    minAmount: -999,
    maxAmount: -999,
  },
} as unknown as DiscoverScheduleEntity;

let schedules: unknown[];
let suggestions: unknown[];
let created: unknown[];
let linked: unknown[];
let canLink: boolean;

beforeEach(() => {
  schedules = [
    schedule('Rent', '2017-01-05', -50_000),
    schedule('Water', '2017-01-06', null),
  ];
  suggestions = [];
  created = [];
  linked = [];
  canLink = true;
  setHandlers({
    'accounts-get': () => [
      { id: 'checking', name: 'Fixture Checking', offbudget: 0, closed: 0 },
    ],
    'payees-get': () => [{ id: 'payee-found', name: 'Fixture Music' }],
    'schedule/suggestions': () => suggestions,
    'schedule/create': args => {
      created.push(args);
      return 'new-schedule';
    },
    'make-filters-from-conditions': () => {
      // A reply the page cannot use, as when the engine fails.
      return canLink ? { filters: [{ amount: -999 }] } : undefined;
    },
    'transactions-batch-update': args => {
      linked.push(args);
    },
    query: args => {
      const { table } = args as { table: string };
      return {
        data:
          table === 'schedules'
            ? schedules
            : JSON.stringify(args).includes('999')
              ? [{ id: 'past-payment' }]
              : [],
        dependencies: [table],
      };
    },
  });
});

afterEach(() => {
  localStorage.clear();
  onlineManager.setOnline(true);
});

function renderPage() {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <MemoryRouter>
        <Schedules />
      </MemoryRouter>
    </TestProviders>,
  );
}

it('says an amount is unknown instead of showing zero, with no network', async () => {
  onlineManager.setOnline(false);
  renderPage();
  expect(await screen.findByTestId('still-to-pay')).toHaveTextContent(
    '500.00 + 1 unknown',
  );
  const water = screen.getByRole('row', { name: /Fixture Water/ });
  expect(within(water).getByTestId('amount')).toHaveTextContent(/^unknown$/);
  expect(screen.getByTestId('group-total')).toHaveTextContent(
    '−500.00 + 1 unknown',
  );
});

it('finds a schedule by its amount, and can start over', async () => {
  renderPage();
  await screen.findByTestId('still-to-pay');
  const search = screen.getByPlaceholderText('Search name, account or amount');
  await userEvent.type(search, '500');
  expect(screen.getAllByTestId('row')).toHaveLength(1);
  // The month's figures are not the filter's.
  expect(screen.getByTestId('still-to-pay')).toHaveTextContent('1 unknown');

  await userEvent.type(search, 'x');
  expect(screen.queryAllByTestId('row')).toHaveLength(0);
  await userEvent.click(
    screen.getByRole('button', { name: 'Clear all filters' }),
  );
  expect(screen.getAllByTestId('row')).toHaveLength(2);
});

it('links the past payments on a second try, without a second schedule', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  suggestions = [suggestion];
  canLink = false;
  renderPage();
  await userEvent.click(
    await screen.findByRole('button', { name: 'Review suggestions' }),
  );
  await userEvent.click(
    await screen.findByRole('button', { name: 'Accept Fixture Music' }),
  );
  expect(
    await screen.findByText('Fixture Music could not be fully added.'),
  ).toBeInTheDocument();
  expect(linked).toEqual([]);

  canLink = true;
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(
    await screen.findByText('Fixture Music is tracked now.'),
  ).toBeInTheDocument();
  expect(created).toHaveLength(1);
  expect(linked).toEqual([
    { updated: [{ id: 'past-payment', schedule: 'new-schedule' }] },
  ]);
});

it('says a day whole, and moves by keyboard into the next month', async () => {
  renderPage();
  await userEvent.click(
    await screen.findByRole('button', { name: 'Calendar' }),
  );
  const grid = await screen.findByRole('grid', {
    name: 'Payments in January 2017',
  });
  expect(
    await within(grid).findByRole('button', {
      name: 'Friday, January 6. Fixture Water, unknown, in 5 days',
    }),
  ).toBeInTheDocument();

  const today = within(grid).getByRole('button', {
    name: 'Today, Sunday, January 1. nothing expected',
  });
  // One day is in the tab order; the arrows do the rest.
  expect(
    within(grid)
      .getAllByRole('button')
      .filter(day => day.tabIndex === 0),
  ).toEqual([today]);
  today.focus();
  await userEvent.keyboard('{ArrowRight>4}');
  expect(document.activeElement).toHaveAccessibleName(
    'Thursday, January 5. Fixture Rent, −500.00, in 4 days',
  );
  expect(
    within(screen.getByRole('region', { name: /^Thu Jan 5/ })).getByRole(
      'button',
      { name: 'Fixture Rent' },
    ),
  ).toBeInTheDocument();

  await userEvent.keyboard('{PageDown}');
  expect(
    await screen.findByRole('grid', { name: 'Payments in February 2017' }),
  ).toBeInTheDocument();
  expect(document.activeElement).toHaveAccessibleName(
    /^Sunday, February 5\. Fixture Rent/,
  );
});

it('keeps the filters when the view changes, and the view for next time', async () => {
  renderPage();
  await userEvent.type(
    await screen.findByPlaceholderText('Search name, account or amount'),
    'rent',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Calendar' }));
  const rent = await screen.findByRole('button', { name: /^Thursday.*Rent/ });
  expect(rent).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Friday.*Water/ })).toBeNull();

  cleanup();
  renderPage();
  expect(await screen.findByRole('grid')).toBeInTheDocument();
});
