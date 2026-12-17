import { send } from '@actual-app/core/platform/client/connection';
import type { BudgetAlertSettings } from '@actual-app/core/types/models';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { BudgetAlerts } from './BudgetAlerts';

// The real settings; `send` stands in for the server, which keeps them.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

let limits: ({ enabled: boolean } & BudgetAlertSettings) | undefined;
let refuse: string | null;
let reports: number;

beforeEach(() => {
  limits = {
    enabled: true,
    close: 80,
    over: 100,
    month: true,
    categories: [],
  };
  refuse = null;
  reports = 0;
  const list = [
    { id: 'food', name: 'Fixture Food', group: 'usual' },
    { id: 'gifts', name: 'Fixture Gifts', group: 'usual' },
  ];
  vi.mocked(send).mockImplementation((async (name: string, args: never) => {
    switch (name) {
      case 'get-categories':
        return {
          list,
          grouped: [{ id: 'usual', name: 'Usual', categories: list }],
        };
      case 'alerts-settings-get':
        return { data: { profile: { 'budget.limit': limits } } };
      case 'alerts-settings-set': {
        if (refuse) return { error: refuse };
        const { profile } = args as {
          profile: { 'budget.limit': Partial<BudgetAlertSettings> };
        };
        limits = { ...limits!, ...profile['budget.limit'] };
        limits.enabled = limits.close !== null || limits.over !== null;
        return { data: {} };
      }
      case 'alerts-budget-report':
        reports += 1;
        return { sent: true };
      default:
        throw new Error(`unexpected ${name}`);
    }
  }) as unknown as typeof send);
});

function renderSettings() {
  return render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <BudgetAlerts />
    </TestProviders>,
  );
}

async function choose(name: string | RegExp, option: string) {
  const user = userEvent.setup();
  await user.click(await screen.findByLabelText(name, { selector: 'button' }));
  await user.click(await screen.findByRole('button', { name: option }));
}

describe('BudgetAlerts', () => {
  it('changes each level, or turns it off, and looks again at once', async () => {
    renderSettings();
    await choose('Close to the budget', '90% spent');
    await waitFor(() => expect(limits?.close).toBe(90));
    await choose('Over the budget', '10% over');
    await waitFor(() => expect(limits?.over).toBe(110));
    await choose('Close to the budget', 'Never');
    await waitFor(() => expect(limits?.close).toBeNull());
    await waitFor(() => expect(reports).toBe(3));
  });

  it('gives one category a level of its own, or none, and takes it back', async () => {
    renderSettings();
    await choose('Categories with their own level', 'Fixture Gifts');
    await waitFor(() =>
      expect(limits?.categories).toEqual([{ categoryId: 'gifts', close: 80 }]),
    );
    await choose('Fixture Gifts', 'Never tell');
    await waitFor(() =>
      expect(limits?.categories).toEqual([
        { categoryId: 'gifts', close: null },
      ]),
    );
    const row = screen.getByRole('listitem', { name: 'Fixture Gifts' });
    await userEvent.click(within(row).getByRole('button', { name: /^Remove/ }));
    await waitFor(() => expect(limits?.categories).toEqual([]));
  });

  it('says when a change was not saved', async () => {
    refuse = 'network-failure';
    renderSettings();
    await userEvent.click(
      await screen.findByRole('checkbox', { name: 'The month as a whole' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not saved (network-failure).',
    );
    expect(limits?.month).toBe(true);
  });

  it('shows nothing with a server that has no such alerts', async () => {
    limits = undefined;
    const { container } = renderSettings();
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('alerts-settings-get'),
    );
    expect(container).toHaveTextContent('');
  });
});
