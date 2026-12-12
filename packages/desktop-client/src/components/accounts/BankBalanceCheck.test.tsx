import { send } from '@actual-app/core/platform/client/connection';
import type { BankBalanceCheck as Check } from '@actual-app/core/server/financial-sync/models';
import { render, screen, waitFor } from '@testing-library/react';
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
};

function renderCheck(onAdjust: (amount: number) => Promise<void>) {
  const store = createTestAppStore();
  const tree = () => (
    <TestProviders store={store}>
      <BankBalanceCheck accountId="checking" onAdjust={onAdjust} />
    </TestProviders>
  );
  const view = render(tree());
  return { store, rerender: () => view.rerender(tree()) };
}

beforeEach(() => {
  vi.mocked(useSheetValue).mockReturnValue(48000);
  // Each read returns new objects with the same figures, as a reload does.
  vi.mocked(send).mockImplementation(async () => ({ ...differs }));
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
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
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
    vi.mocked(send).mockResolvedValue({
      ...differs,
      openingWaiting: true,
    });
    renderCheck(vi.fn());

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Waiting for another device',
    );
    expect(
      screen.queryByRole('button', { name: /Add an adjustment/ }),
    ).not.toBeInTheDocument();
  });
});
