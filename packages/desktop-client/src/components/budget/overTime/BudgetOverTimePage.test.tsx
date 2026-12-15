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

beforeEach(() => {
  // The chosen month is remembered on the device.
  localStorage.clear();
  readMonth = cells;
  saved = [];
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
  });
});

const initialWidth = window.innerWidth;
afterEach(() => {
  onlineManager.setOnline(true);
  window.innerWidth = initialWidth;
});

function renderPage(prefs: SyncedPrefs = {}) {
  const store = createTestAppStore();
  store.dispatch(mergeSyncedPrefs(prefs));
  render(
    <TestProviders store={store} queryClient={createTestQueryClient()}>
      <MemoryRouter>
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
});
