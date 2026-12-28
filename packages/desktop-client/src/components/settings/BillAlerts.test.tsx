import { send } from '@actual-app/core/platform/client/connection';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { BillAlerts } from './BillAlerts';

// The real setting; `send` stands in for the server, which keeps it.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

let bills: { enabled: boolean } | undefined;
let refuse: string | null;
let reports: number;

beforeEach(() => {
  bills = { enabled: true };
  refuse = null;
  reports = 0;
  vi.mocked(send).mockImplementation((async (name: string, args: never) => {
    switch (name) {
      case 'alerts-settings-get':
        return { data: { profile: { 'bill.attention': bills } } };
      case 'alerts-settings-set': {
        if (refuse) return { error: refuse };
        const change = args as {
          profile: { 'bill.attention': { enabled: boolean } };
        };
        bills = change.profile['bill.attention'];
        return { data: { profile: { 'bill.attention': bills } } };
      }
      case 'alerts-bills-report':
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
      <BillAlerts />
    </TestProviders>,
  );
}

const toggle = () =>
  screen.findByRole('checkbox', { name: 'Bills that need attention' });

describe('BillAlerts', () => {
  it('turns the alerts off and on, and looks again at once', async () => {
    renderSettings();
    expect(await toggle()).toBeChecked();
    await userEvent.click(await toggle());
    await waitFor(async () => expect(await toggle()).not.toBeChecked());
    expect(bills).toEqual({ enabled: false });
    await userEvent.click(await toggle());
    await waitFor(() => expect(bills).toEqual({ enabled: true }));
    await waitFor(() => expect(reports).toBe(2));
  });

  it('says when a change was not saved', async () => {
    refuse = 'network-failure';
    renderSettings();
    await userEvent.click(await toggle());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not saved (network-failure).',
    );
    expect(await toggle()).toBeChecked();
  });

  it('shows nothing with a server that has no such alerts', async () => {
    bills = undefined;
    const { container } = renderSettings();
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('alerts-settings-get'),
    );
    expect(container).toHaveTextContent('');
  });
});
