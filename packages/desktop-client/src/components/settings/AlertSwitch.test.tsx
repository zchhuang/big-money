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
import { HeldAlerts } from './HeldAlerts';

// The real settings; `send` stands in for the server, which keeps it.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const SWITCHES = [
  {
    type: 'bill.attention',
    report: 'alerts-bills-report',
    name: 'Bills that need attention',
    Switch: BillAlerts,
  },
  {
    type: 'held.attention',
    report: 'alerts-held-report',
    name: 'Bank changes held back',
    Switch: HeldAlerts,
  },
] as const;

let setting: { enabled: boolean } | undefined;
let refuse: string | null;
let reports: string[];

function profile() {
  return { 'bill.attention': setting, 'held.attention': setting };
}

beforeEach(() => {
  setting = { enabled: true };
  refuse = null;
  reports = [];
  vi.mocked(send).mockImplementation((async (name: string, args: never) => {
    switch (name) {
      case 'alerts-settings-get':
        return { data: { profile: profile() } };
      case 'alerts-settings-set': {
        if (refuse) return { error: refuse };
        const change = args as { profile: Record<string, typeof setting> };
        [setting] = Object.values(change.profile);
        return { data: { profile: profile() } };
      }
      case 'alerts-bills-report':
      case 'alerts-held-report':
        reports.push(name);
        return { sent: true };
      default:
        throw new Error(`unexpected ${name}`);
    }
  }) as unknown as typeof send);
});

describe.each(SWITCHES)('$type', ({ type, report, name, Switch }) => {
  function renderSettings() {
    return render(
      <TestProviders
        store={createTestAppStore()}
        queryClient={createTestQueryClient()}
      >
        <Switch />
      </TestProviders>,
    );
  }
  const toggle = () => screen.findByRole('checkbox', { name });

  it('turns the alerts off and on, and looks again at once', async () => {
    renderSettings();
    expect(await toggle()).toBeChecked();
    await userEvent.click(await toggle());
    await waitFor(async () => expect(await toggle()).not.toBeChecked());
    expect(send).toHaveBeenCalledWith('alerts-settings-set', {
      profile: { [type]: { enabled: false } },
    });
    await userEvent.click(await toggle());
    await waitFor(() => expect(setting).toEqual({ enabled: true }));
    await waitFor(() => expect(reports).toEqual([report, report]));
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
    setting = undefined;
    const { container } = renderSettings();
    await waitFor(() =>
      expect(send).toHaveBeenCalledWith('alerts-settings-get'),
    );
    expect(container).toHaveTextContent('');
  });
});
