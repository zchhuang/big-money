import { MemoryRouter, Route, Routes, useLocation } from 'react-router';

import { listen, send } from '@actual-app/core/platform/client/connection';
import type { BankBalanceCheck as Check } from '@actual-app/core/server/financial-sync/models';
import type { HeldRow } from '@actual-app/core/types/models';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { useSheetValue } from '#hooks/useSheetValue';
import { createTestAppStore, TestProviders } from '#mocks';

import { BankBalanceCheck } from './BankBalanceCheck';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));
vi.mock('#hooks/useSheetValue', () => ({ useSheetValue: vi.fn() }));

// The budget is 480.00 against a bank balance of 500.00.
const differs: Check = {
  account: 'checking',
  bankBalance: 50000,
  asOf: '2026-11-12T10:00:00.000Z',
  unavailable: [],
  budgetBalance: 48000,
  pending: 0,
  difference: -2000,
  openingFollows: false,
  openingWaiting: false,
  valuationWaiting: false,
  trackingTransfers: 0,
  reconciledValuationDifference: 0,
};

function heldRow(key: string): HeldRow {
  return {
    kind: 'transaction',
    reason: 'locked',
    key,
    account: 'checking',
    rowId: `row-${key}`,
    bank: { date: '2026-11-10', amount: -1000, pending: false, payee: 'Shop' },
    budget: { date: '2026-11-10', amount: -900, pending: false },
  };
}
// The engine's answers, by handler: the check, and the account's held list.
function answer({
  check = differs,
  held = { data: { asOf: '2026-11-12T10:00:00.000Z', rows: [] } } as unknown,
}: { check?: Check; held?: unknown } = {}) {
  vi.mocked(send).mockImplementation((async (name: string) => {
    if (name === 'financial-balance-check') return { ...check };
    if (name === 'financial-held-review') {
      if (held instanceof Error) throw held;
      return held;
    }
    return null;
  }) as typeof send);
}
function sent(name: string) {
  return vi.mocked(send).mock.calls.filter(([n]) => n === name);
}

// What a change to the budget's rows sends, here or from another device.
function rowsChanged() {
  for (const [name, handler] of vi.mocked(listen).mock.calls) {
    if (name === 'sync-event') {
      (handler as (event: unknown) => void)({
        type: 'applied',
        tables: ['transactions'],
      });
    }
  }
}

function ReviewPage() {
  return <div data-testid="review">{useLocation().pathname}</div>;
}

function renderCheck(onAdjust: (amount: number) => Promise<void>) {
  const store = createTestAppStore();
  const tree = () => (
    <TestProviders store={store}>
      <MemoryRouter initialEntries={['/accounts/checking']}>
        <Routes>
          <Route
            path="/accounts/:id"
            element={
              <BankBalanceCheck accountId="checking" onAdjust={onAdjust} />
            }
          />
          <Route path="/review" element={<ReviewPage />} />
        </Routes>
      </MemoryRouter>
    </TestProviders>
  );
  const view = render(tree());
  return { store, rerender: () => view.rerender(tree()) };
}

beforeEach(() => {
  vi.mocked(useSheetValue).mockReturnValue(48000);
  // Each read returns new objects with the same figures, as a reload does.
  answer();
});
afterEach(() => vi.clearAllMocks());

describe('BankBalanceCheck', () => {
  it('adds exactly one adjustment however often it is pressed, even when the check reloads meanwhile', async () => {
    // Stays unfinished until the end, as while the rules run.
    const finishers: Array<() => void> = [];
    const onAdjust = vi.fn(
      () => new Promise<void>(resolve => finishers.push(resolve)),
    );
    const finish = () => finishers.forEach(resolve => resolve());
    const { rerender } = renderCheck(onAdjust);
    const button = await screen.findByRole('button', {
      name: 'Add an adjustment of 20.00',
    });

    await userEvent.click(button);
    await userEvent.click(button);
    // The rules run while a sync reloads the same figures.
    vi.mocked(useSheetValue).mockReturnValue(48001);
    rerender();
    await waitFor(() =>
      expect(sent('financial-balance-check')).toHaveLength(2),
    );
    await userEvent.click(button);
    finish();

    expect(onAdjust).toHaveBeenCalledTimes(1);
    expect(onAdjust).toHaveBeenCalledWith(2000);
    expect(button).toBeDisabled();
  });

  it('says so when the adjustment fails, and lets the user try again', async () => {
    const onAdjust = vi.fn().mockRejectedValueOnce(new Error('offline'));
    const { store } = renderCheck(onAdjust);
    const button = await screen.findByRole('button', {
      name: 'Add an adjustment of 20.00',
    });

    await userEvent.click(button);

    await waitFor(() =>
      expect(store.getState().notifications.notifications).toEqual([
        expect.objectContaining({
          type: 'error',
          message:
            'The adjustment could not be added. The account is unchanged; try again.',
        }),
      ]),
    );
    expect(button).toBeEnabled();
  });

  it('offers no adjustment while a Starting Balance from another device is on its way', async () => {
    answer({ check: { ...differs, openingWaiting: true } });
    renderCheck(vi.fn());

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Waiting for another device',
    );
    expect(
      screen.queryByRole('button', { name: /Add an adjustment/ }),
    ).not.toBeInTheDocument();
  });

  it("says how many of the account's bank transactions are held back, and opens Review", async () => {
    answer({
      held: {
        data: {
          asOf: '2026-11-12T10:00:00.000Z',
          rows: [heldRow('a'), heldRow('b')],
        },
      },
    });
    renderCheck(vi.fn());

    expect(
      await screen.findByText(
        '2 bank transactions in this account are held back, so it may differ from the bank.',
      ),
    ).toBeInTheDocument();
    // Asked for this account only.
    expect(sent('financial-held-review')).toEqual([
      ['financial-held-review', { accountId: 'checking' }],
    ]);

    await userEvent.click(screen.getByRole('button', { name: 'See why' }));
    expect(await screen.findByTestId('review')).toHaveTextContent('/review');
  });

  it('names one held transaction in the singular', async () => {
    answer({
      held: {
        data: { asOf: '2026-11-12T10:00:00.000Z', rows: [heldRow('a')] },
      },
    });
    renderCheck(vi.fn());

    expect(
      await screen.findByText(
        '1 bank transaction in this account is held back, so it may differ from the bank.',
      ),
    ).toBeInTheDocument();
  });

  it.each([
    ['nothing is held', undefined],
    ['the list cannot be read', { error: 'network-failure' }],
    ['the engine fails', new Error('database is locked')],
  ])('says nothing about held rows when %s', async (_, held) => {
    answer(held === undefined ? {} : { held });
    renderCheck(vi.fn());

    await screen.findByRole('status');
    await waitFor(() => expect(sent('financial-held-review')).toHaveLength(1));
    expect(screen.queryByText(/held back/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'See why' }),
    ).not.toBeInTheDocument();
  });

  it('drops the line once the held row is unlocked, though the balance is unchanged', async () => {
    answer({
      held: {
        data: { asOf: '2026-11-12T10:00:00.000Z', rows: [heldRow('a')] },
      },
    });
    renderCheck(vi.fn());
    await screen.findByText(/1 bank transaction in this account is held back/);

    // Unlocked on the account page: the same balance and bank figures, and
    // nothing held any more.
    answer();
    act(() => rowsChanged());

    await waitFor(() =>
      expect(screen.queryByText(/held back/)).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Differs from the bank',
    );
  });

  it('announces the held line to screen readers', async () => {
    answer({
      held: {
        data: { asOf: '2026-11-12T10:00:00.000Z', rows: [heldRow('a')] },
      },
    });
    renderCheck(vi.fn());

    await waitFor(() =>
      expect(
        screen
          .getAllByRole('status')
          .some(status => /held back/.test(status.textContent ?? '')),
      ).toBe(true),
    );
  });
});
