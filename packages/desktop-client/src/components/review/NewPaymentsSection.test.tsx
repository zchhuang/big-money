import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';

import { NewPaymentsSection } from './NewPaymentsSection';

// The real section, hook and calculation over the real client connection; a
// fake backend answers. Every name and figure is invented. Tests run on
// 2017-01-01.
const setHandlers = installFakeBackend();

const categories = [
  { id: 'car', name: 'Car', group: 'living' },
  { id: 'investing', name: 'Investing', group: 'living' },
];

function spend(id: string, date: string, category: string, spent: number) {
  return {
    id,
    date,
    amount: -spent * 100,
    account: 'checking',
    category,
    payee: null as string | null,
    payeeName: null as string | null,
    schedule: null,
    transferId: null,
    isStartingBalance: false,
    isToOffBudget: false,
  };
}

const tires = {
  ...spend('tires', '2017-01-01', 'car', 900),
  payee: 'p-tires',
  payeeName: 'Sample Tires',
};
const toBrokerage = {
  ...spend('move', '2016-12-20', 'investing', 5000),
  payee: 'p-brokerage',
  isToOffBudget: true,
};

let answers: unknown[];
let result: { error: 'changed' } | null;
let store: ReturnType<typeof createTestAppStore>;

beforeEach(() => {
  answers = [];
  result = null;
  const transactions = [
    { ...spend('open', '2016-07-01', 'car', -3000), isStartingBalance: true },
    ...['07', '08', '09', '10', '11', '12'].map(month =>
      spend(`car-${month}`, `2016-${month}-14`, 'car', 60),
    ),
    tires,
    toBrokerage,
  ];
  setHandlers({
    'get-categories': () => ({
      grouped: [{ id: 'living', name: 'Living', categories }],
      list: categories,
    }),
    'accounts-get': () => [
      { id: 'checking', name: 'Checking', offbudget: 0, closed: 0 },
      { id: 'brokerage', name: 'Sample Brokerage', offbudget: 1, closed: 0 },
    ],
    'payees-get': () => [
      { id: 'p-tires', name: 'Sample Tires' },
      { id: 'p-brokerage', name: '', transfer_acct: 'brokerage' },
    ],
    'budget/sort-payment': args => {
      answers.push(args);
      return result;
    },
    query: args => {
      const isHistory = JSON.stringify(args).includes('starting_balance_flag');
      return {
        data: isHistory ? transactions : [],
        dependencies: ['transactions'],
      };
    },
  });
});

function renderSection(accountIds: string[] | null = null) {
  store = createTestAppStore();
  render(
    <TestProviders store={store} queryClient={createTestQueryClient()}>
      <NewPaymentsSection
        accountIds={accountIds}
        formatDate={date => date}
        format={value => String(value / 100)}
      />
    </TestProviders>,
  );
}

const rows = () => screen.findAllByRole('listitem');
const messages = () =>
  store.getState().notifications.notifications.map(({ message }) => message);

describe('NewPaymentsSection', () => {
  it('says what each looks like and why, and writes nothing by itself', async () => {
    renderSection();
    const [first, second] = await rows();
    expect(first).toHaveTextContent('Sample Tires');
    expect(first).toHaveTextContent('Looks like a one-off');
    expect(first).toHaveTextContent('15× a usual Car month');
    // A transfer's payee is the account.
    expect(second).toHaveTextContent('Sample Brokerage');
    expect(second).toHaveTextContent('Money moved');
    expect(screen.getByText('2 payments to look at')).toBeVisible();
    expect(answers).toEqual([]);
  });

  it.each([
    [0, 'Move outside the month', 'tires', 'car', 'oneOff'],
    [0, 'Usual', 'tires', 'car', 'usual'],
    [0, 'Every year', 'tires', 'car', 'yearly'],
    [0, 'Dismiss', 'tires', 'car', 'dismissed'],
    [1, 'Move outside the month', 'move', 'investing', 'moved'],
  ])(
    'row %i: %s is sent for %s, with an Undo',
    async (index, label, transactionId, category, answer) => {
      renderSection();
      const row = (await rows())[index];
      await userEvent.click(
        within(row).getByRole('button', { name: new RegExp(`^${label}`) }),
      );
      expect(answers).toEqual([{ transactionId, category, answer }]);
      await waitFor(() => expect(messages()).toHaveLength(1));
      expect(
        store.getState().notifications.notifications[0].button?.title,
      ).toBe('Undo');
    },
  );

  it('drops an answered payment and moves focus to the next', async () => {
    renderSection();
    await userEvent.click(
      within((await rows())[0]).getByRole('button', { name: /^Usual/ }),
    );
    await waitFor(() => expect(messages()).toHaveLength(1));
    store.dispatch(
      mergeSyncedPrefs({ 'budget-sorted-spending': '{"tires":"usual"}' }),
    );
    await waitFor(() =>
      expect(screen.getAllByRole('listitem')).toHaveLength(1),
    );
    expect(
      screen.getByRole('button', {
        name: /^Move outside the month: Sample Brokerage/,
      }),
    ).toHaveFocus();
  });

  it('says so when the payment changed, with nothing to undo', async () => {
    result = { error: 'changed' };
    renderSection();
    await userEvent.click(
      within((await rows())[0]).getByRole('button', { name: /^Usual/ }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'This payment changed in the meantime.',
    );
    expect(messages()).toEqual([]);
  });

  it('lists only the accounts the lane covers', async () => {
    renderSection(['another']);
    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());
    expect(screen.queryByRole('listitem')).toBeNull();
  });
});
