import { MemoryRouter } from 'react-router';

import type { SyncedPrefs } from '@actual-app/core/types/prefs';
import { onlineManager } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';

import { BudgetOverTimePage } from './BudgetOverTimePage';

// The real page, hooks and model over the real client connection; a fake
// backend answers for the budget's engine. Every name and figure is invented.
// Tests run on 2017-01-01.
const setHandlers = installFakeBackend();

const food = { id: 'food', name: 'Fixture Food' };
const groups = [
  {
    ...food,
    categories: [{ id: 'groceries', name: 'Groceries', group: 'food' }],
  },
];

/** A month with 120 of 100 spent on food, which rolls over in December. */
function cells(month: string) {
  const sheet = `budget${month.replace('-', '')}`;
  return Object.entries({
    'total-spent': -12_000,
    'total-budgeted': -10_000,
    'total-income': 50_000,
    'to-budget': 4_200,
    'real-saved': 38_000,
    'total-saved': 41_000,
    'group-sum-amount-food': -12_000,
    'group-budget-food': 10_000,
    'group-leftover-food': -2_000,
    'sum-amount-groceries': -12_000,
    'budget-groceries': 10_000,
    'leftover-groceries': -2_000,
    'carryover-groceries': month === '2016-12',
  }).map(([name, value]) => ({ name: `${sheet}!${name}`, value }));
}

let readMonth: (month: string) => unknown;
let saved: unknown[];
let read: unknown[];
let schedules: unknown[];
let spending: unknown[];
let canRead: (table: string) => boolean;

/** A bill of the checking account, due once a month from `next_date`. */
function bill(name: string, next_date: string, amount: number | null) {
  return {
    id: name,
    name,
    next_date,
    completed: false,
    posts_transaction: false,
    _payee: `payee-${name}`,
    _account: 'checking',
    _amount: amount,
    _amountOp: 'is',
    _date: { frequency: 'monthly', start: next_date },
    _conditions: [],
  };
}

beforeEach(() => {
  // The chosen month is remembered on the device.
  localStorage.clear();
  readMonth = cells;
  saved = [];
  read = [];
  schedules = [];
  spending = [];
  canRead = () => true;
  const month = (args: unknown) => {
    return readMonth((args as { month: string }).month);
  };
  setHandlers({
    'get-budget-bounds': () => ({ start: '2016-01', end: '2017-12' }),
    'get-categories': () => ({
      grouped: groups,
      list: groups.flatMap(group => group.categories),
    }),
    'envelope-budget-month': month,
    'tracking-budget-month': month,
    'budget/budget-amount': args => {
      saved.push(args);
      return null;
    },
    'alerts-mark-read': args => {
      read.push(args);
      return { data: { updated: 1 } };
    },
    'accounts-get': () => [
      { id: 'checking', name: 'Fixture Checking', offbudget: 0, closed: 0 },
      { id: 'card', name: 'Fixture Card', offbudget: 0, closed: 0 },
    ],
    'payees-get': () => [
      { id: 'payee-Card', name: 'Fixture Card', transfer_acct: 'card' },
    ],
    'schedule/get-created-dates': () => ({}),
    query: args => {
      const { table, groupExpressions } = args as {
        table: string;
        groupExpressions: unknown[];
      };
      if (!canRead(table)) return undefined;
      return {
        data:
          table === 'schedules'
            ? schedules
            : table === 'transactions' && groupExpressions.length > 0
              ? spending
              : [],
        dependencies: [table],
      };
    },
  });
});

const initialWidth = window.innerWidth;
afterEach(() => {
  onlineManager.setOnline(true);
  window.innerWidth = initialWidth;
});

function renderPage(prefs: SyncedPrefs = {}, entry = '/budget') {
  const store = createTestAppStore();
  store.dispatch(mergeSyncedPrefs(prefs));
  render(
    <TestProviders store={store} queryClient={createTestQueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <BudgetOverTimePage />
      </MemoryRouter>
    </TestProviders>,
  );
}

const button = (name: string | RegExp) => screen.findByRole('button', { name });

describe('BudgetOverTimePage', () => {
  it('opens and saves with no network, as it is all on this device', async () => {
    onlineManager.setOnline(false);
    renderPage();
    await userEvent.click(await button(/^Budgeted for Groceries/));
    await userEvent.keyboard('250{Enter}');
    await vi.waitFor(() =>
      expect(saved).toEqual([
        { month: '2017-01', category: 'groceries', amount: 25_000 },
      ]),
    );
  });

  it('says each figure with its name', async () => {
    renderPage();
    expect(await button('Budgeted for Groceries: 100.00')).toBeInTheDocument();
    expect(await button('Transactions in Groceries: 120.00')).toBeVisible();
    expect(await button('Left in Groceries: −20.00')).toBeVisible();
    expect(await button('To budget: 42.00')).toBeVisible();
    await userEvent.click(await button('Previous month'));
    expect(await button('Left in Groceries: −20.00, rolls over')).toBeVisible();
  });

  it('says no figure in privacy mode', async () => {
    renderPage({ isPrivacyEnabled: 'true' });
    for (const name of [
      'Budgeted for Groceries',
      'Transactions in Groceries',
      'Left in Groceries',
      'To budget',
    ]) {
      expect(await button(name)).toBeInTheDocument();
    }
  });

  it.each(['{Enter}', '{Escape}'])(
    'keeps the focus where it was after %s',
    async key => {
      renderPage();
      await userEvent.click(await button(/^Budgeted for Groceries/));
      await userEvent.keyboard(`7${key}`);
      expect(await button(/^Budgeted for Groceries/)).toHaveFocus();
    },
  );

  it('stays on the page while months outside it load', async () => {
    let release = () => undefined as void;
    renderPage();
    const all = await screen.findByRole('toolbar', {
      name: 'All spending, month by month',
    });
    await userEvent.click(
      within(all).getByRole('button', { name: /^July 2016/ }),
    );
    const held = new Promise<void>(resolve => (release = resolve));
    readMonth = month => held.then(() => cells(month));
    await userEvent.click(await button('Previous month'));
    // June is not among the seven months: the page waits with July in place.
    expect(screen.getByRole('status')).toHaveTextContent('Loading June 2016');
    expect(screen.getByTestId('over-time-month')).toHaveTextContent(
      'July 2016',
    );
    expect(
      screen.getByRole('region', { name: 'Fixture Food' }),
    ).toBeInTheDocument();
    await act(async () => release());
    await vi.waitFor(() =>
      expect(screen.getByTestId('over-time-month')).toHaveTextContent(
        'June 2016',
      ),
    );
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('counts two quick presses of an arrow as two months', async () => {
    let release = () => undefined as void;
    renderPage();
    const back = await button('Previous month');
    const held = new Promise<void>(resolve => (release = resolve));
    readMonth = month => held.then(() => cells(month));
    // Seven months back, past those read at the start.
    for (let step = 0; step < 8; step++) await userEvent.click(back);
    expect(screen.getByRole('status')).toHaveTextContent('Loading May 2016');
    await act(async () => release());
    await vi.waitFor(() =>
      expect(screen.getByTestId('over-time-month')).toHaveTextContent(
        'May 2016',
      ),
    );
  });

  it.each(['envelope', 'tracking'])(
    'opens an overspent group on a phone in a budget of type %s',
    async budgetType => {
      window.innerWidth = 375;
      renderPage({ budgetType } as SyncedPrefs);
      expect(await button(/^Left in Groceries/)).toBeInTheDocument();
    },
  );

  it('opens at the category an alert is about, in this month', async () => {
    window.innerWidth = 375;
    // Nothing is overspent, so the phone would keep the group closed.
    readMonth = month =>
      cells(month).map(({ name, value }) => ({
        name,
        value: name.endsWith('leftover-groceries') ? 2_000 : value,
      }));
    localStorage.setItem('budget.startMonth', JSON.stringify('2016-11'));
    renderPage({}, '/budget?category=groceries&alert=alert-1');
    expect(await button(/^Left in Groceries/)).toBeInTheDocument();
    expect(screen.getByTestId('over-time-month')).toHaveTextContent(
      'January 2017',
    );
    expect(screen.getByRole('row', { current: true })).toHaveTextContent(
      'Groceries',
    );
    await vi.waitFor(() => expect(read).toEqual([{ ids: ['alert-1'] }]));
  });

  it('shows what a tracking budget will save, and what it did', async () => {
    renderPage({ budgetType: 'tracking' });
    expect(await screen.findByText('Projected savings')).toBeVisible();
    expect(screen.getByText('410.00')).toBeVisible();
    await userEvent.click(await button('Previous month'));
    expect(await screen.findByText('Saved')).toBeVisible();
    expect(screen.getByText('380.00')).toBeVisible();
  });

  it('gives a group its scale, and its months by arrow key', async () => {
    renderPage();
    const panel = await screen.findByRole('region', { name: 'Fixture Food' });
    expect(panel).toHaveTextContent('Scale: 0 to 120');
    const months = within(panel).getByRole('toolbar');
    const last = within(months).getByRole('button', {
      name: 'January 2017: spent 120.00 of 100.00',
    });
    act(() => last.focus());
    await userEvent.keyboard('{ArrowLeft}{Enter}');
    expect(screen.getByTestId('over-time-month')).toHaveTextContent(
      'December 2016',
    );
  });

  describe('how the month stands', () => {
    const answer = () => screen.findByTestId('month-answer');
    const food = (date: string, amount: number) => ({
      date,
      category: 'groceries',
      amount,
    });

    it('takes the bills still due off the budget, and lists them', async () => {
      spending = [food('2017-01-01', -2_500), food('2016-12-31', -7_100)];
      schedules = [
        bill('Rent', '2017-01-05', -4_000),
        // Its purchases counted when they were made.
        bill('Card', '2017-01-06', -900),
        bill('Water', '2017-01-07', null),
      ];
      renderPage();
      // 100 budgeted, less 25 spent and 40 due.
      expect(await answer()).toHaveTextContent(
        'On track: 35.00 left after bills',
      );
      expect(screen.getByText(/has no amount/)).toBeInTheDocument();
      const due = screen.getByRole('region', { name: 'Still due' });
      expect(within(due).getAllByRole('listitem')).toHaveLength(2);
      expect(due).toHaveTextContent(
        'Rent−40.00no category yet · Thu Jan 5 · in 4 days',
      );
      expect(due).toHaveTextContent('Waterunknown');
    });

    it('warns when the bills take it over the budget', async () => {
      spending = [food('2017-01-01', -2_500)];
      schedules = [bill('Rent', '2017-01-05', -9_000)];
      renderPage();
      expect(await answer()).toHaveTextContent(
        'Over by 15.00 once the bills are paid',
      );
    });

    it('says how a month that is over ended, with no bills', async () => {
      spending = [food('2016-12-05', -8_000)];
      schedules = [bill('Rent', '2017-01-05', -9_000)];
      renderPage();
      await userEvent.click(await button('Previous month'));
      await vi.waitFor(async () =>
        expect(await answer()).toHaveTextContent('Ended 20.00 under budget'),
      );
      expect(screen.queryByText('Still due')).toBeNull();
    });

    it('judges without bills when the schedules cannot be read', async () => {
      spending = [food('2017-01-01', -2_500)];
      schedules = [bill('Rent', '2017-01-05', -4_000)];
      canRead = table => table !== 'schedules';
      renderPage();
      expect(await answer()).toHaveTextContent('75.00 left');
      expect(screen.getByText(/no bills are counted/)).toBeInTheDocument();
      expect(screen.queryByText('Still due')).toBeNull();
    });
  });

  describe('where it went', () => {
    const inGroceries = {
      _actions: [{ op: 'set', field: 'category', value: 'groceries' }],
    };

    it('takes a bill off what its category and group have left', async () => {
      schedules = [
        { ...bill('Market', '2017-01-05', -4_000), ...inGroceries },
        bill('Rent', '2017-01-06', -700),
      ];
      renderPage();
      const panel = await screen.findByRole('region', { name: 'Fixture Food' });
      await vi.waitFor(() =>
        // The group's row, then its only category's.
        expect(
          within(panel).getAllByText(
            (_, element) => element?.textContent === '−60.00 after bills',
          ),
        ).toHaveLength(2),
      );
      // The figure itself stays the table's.
      expect(await button('Left in Groceries: −20.00')).toBeVisible();
      expect(
        screen.getByRole('region', { name: 'Where it went' }),
      ).toHaveTextContent('7.00 still due has no category yet');
      expect(
        screen.getByRole('region', { name: 'Still due' }),
      ).toHaveTextContent('Market−40.00Groceries');
    });

    it('closes a group, and says what is overspent in it', async () => {
      renderPage();
      const panel = await screen.findByRole('region', { name: 'Fixture Food' });
      const header = within(panel).getAllByRole('button')[0];
      expect(header).toHaveAttribute('aria-expanded', 'true');
      await userEvent.click(header);
      expect(screen.queryByRole('button', { name: /^Left in/ })).toBeNull();
      expect(panel).toHaveTextContent('1 overspent');
    });
  });
});
