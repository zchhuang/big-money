import { MemoryRouter, Route, Routes } from 'react-router';

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';

import { OneOffsPage } from './OneOffsPage';

// The real page and hooks over the real client connection; a fake backend
// answers for the budget's engine. Every name and figure is invented. Tests
// run on 2017-01-01.
const setHandlers = installFakeBackend();

const grouped = [
  {
    id: 'living',
    name: 'Living',
    categories: [{ id: 'food', name: 'Food', group: 'living' }],
  },
  {
    id: 'out',
    name: 'Outside the month',
    categories: [
      { id: 'one', name: 'One-offs', group: 'out' },
      { id: 'moved', name: 'Moved to investments', group: 'out' },
    ],
  },
];

function row(
  id: string,
  date: string,
  category: string,
  amount: number,
  transfer: string | null = null,
) {
  return { id, date, category, amount, payee: null, notes: id, transfer };
}

let asked: unknown[];

beforeEach(() => {
  asked = [];
  setHandlers({
    'get-budget-bounds': () => ({ start: '2016-01', end: '2017-12' }),
    'get-categories': () => ({
      grouped,
      list: grouped.flatMap(({ categories }) => categories),
    }),
    query: args => {
      asked.push(args);
      return {
        data: [
          row('Washer', '2017-01-05', 'one', -84000),
          row('To the IRA', '2017-01-06', 'moved', -500000, 'ira-side'),
          row('Oven repair', '2016-12-12', 'food', -60000),
        ],
        dependencies: ['transactions'],
      };
    },
  });
});

function renderPage(prefs: Record<string, string>, path = '/budget/one-offs') {
  const store = createTestAppStore();
  store.dispatch(mergeSyncedPrefs(prefs));
  render(
    <TestProviders store={store} queryClient={createTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/budget/one-offs" element={<OneOffsPage />} />
        </Routes>
      </MemoryRouter>
    </TestProviders>,
  );
}

const outside = {
  'budget-outside-month-groups': '["out"]',
  'budget-sorted-spending': '{"Oven repair":"oneOff"}',
};

describe('OneOffsPage', () => {
  it('says so when nothing is kept outside the month, and reads nothing', async () => {
    renderPage({});
    expect(
      await screen.findByText(/Nothing is kept outside the month yet/),
    ).toBeVisible();
    expect(asked).toEqual([]);
  });

  it("gives the year's total, spent and moved, by category and month", async () => {
    renderPage(outside);
    expect(await screen.findByTestId('one-offs-answer')).toHaveTextContent(
      'Outside the month in 2017: 5,840.00',
    );
    expect(
      screen.getByText(/was moved to your own accounts/),
    ).toHaveTextContent('840.00 was spent; 5,000.00 was moved');
    const table = screen.getByRole('region', { name: 'By category and month' });
    const cells = (name: RegExp) =>
      within(within(table).getByRole('row', { name }))
        .getAllByRole('cell')
        .map(({ textContent }) => textContent);
    expect(cells(/^One-offs/)).toEqual([
      '840.00',
      ...Array(11).fill('·'),
      '840.00',
    ]);
    expect(cells(/^Total/).at(-1)).toBe('5,840.00');
    // December's repair is last year's.
    expect(within(table).queryByRole('row', { name: /^Food/ })).toBeNull();
    expect(screen.getByText('To the IRA')).toBeVisible();
  });

  it('shows a sorted payment of another year with its own category', async () => {
    renderPage(outside);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Previous year' }),
    );
    expect(await screen.findByTestId('one-offs-answer')).toHaveTextContent(
      'Outside the month in 2016: 600.00',
    );
    expect(
      screen.getByText('Dec 12 · Spent · Food, sorted as not usual'),
    ).toBeVisible();
  });
});
