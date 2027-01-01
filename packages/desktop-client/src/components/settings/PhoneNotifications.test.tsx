import { send } from '@actual-app/core/platform/client/connection';
import type {
  AlertChannel,
  AlertSettings,
} from '@actual-app/core/types/models';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { PhoneNotifications } from './PhoneNotifications';

// Phone notifications in the real component. Only the budget's engine
// (`send`), which calls the server, is stood in for: by a small fake server
// that keeps channels and settings. Invented fixture values only.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const KEY = 'k'.repeat(32);
let channels: AlertChannel[];
let settings: AlertSettings;
let calls: Array<[string, unknown]>;
let refuse: string | null;

function serve() {
  vi.mocked(send).mockImplementation((async (name: string, args: unknown) => {
    calls.push([name, args]);
    if (refuse) return { error: refuse };
    switch (name) {
      case 'alerts-channels-get':
        return { data: channels };
      case 'alerts-settings-get':
        return { data: settings };
      case 'alerts-channel-add': {
        const { target, label } = args as { target: string; label: string };
        if (!target.startsWith('https://')) {
          return { error: 'invalid-bark-target' };
        }
        if (!target.startsWith('https://api.day.app/')) {
          return { error: 'bark-server-owner-only' };
        }
        const channel: AlertChannel = {
          id: 'c1',
          kind: 'bark',
          label,
          state: 'pending',
          createdAt: new Date().toISOString(),
          lastSuccessAt: null,
          lastDelivery: null,
        };
        channels = [channel];
        return {
          data: {
            channel,
            secret: {
              algorithm: 'AES256',
              mode: 'GCM',
              key: KEY,
              iv: 'i'.repeat(12),
            },
          },
        };
      }
      case 'alerts-channel-test':
        channels = channels.map(c => ({
          ...c,
          state: 'active',
          lastDelivery: {
            kind: 'test',
            state: 'sent',
            at: new Date().toISOString(),
            errorCode: null,
          },
        }));
        return { data: { status: 'sent', code: null } };
      case 'alerts-settings-set': {
        const { person } = args as { person: Partial<AlertSettings['person']> };
        settings = { ...settings, person: { ...settings.person, ...person } };
        return { data: settings };
      }
      default:
        throw new Error(`unexpected ${name}`);
    }
  }) as unknown as typeof send);
}

function renderSettings() {
  render(
    <TestProviders
      store={createTestAppStore()}
      queryClient={createTestQueryClient()}
    >
      <PhoneNotifications />
    </TestProviders>,
  );
}

beforeEach(() => {
  vi.mocked(send).mockReset();
  channels = [];
  settings = {
    profile: {
      'budget.limit': {
        enabled: true,
        close: 80,
        over: 100,
        month: true,
        categories: [],
      },
      'bill.attention': { enabled: true },
      'held.attention': { enabled: true },
      'transaction.large': {
        enabled: true,
        threshold: { code: 'USD', scale: 2, minor: '50000' },
      },
      'balance.low': { enabled: false, accounts: [] },
    },
    person: {
      timezone: 'America/Chicago',
      summaryTime: '08:00',
      quietHours: { start: '22:00', end: '07:00' },
      lockScreen: 'detailed',
    },
  };
  calls = [];
  refuse = null;
  serve();
});

describe('PhoneNotifications', () => {
  it('adds a phone, shows its key once, and turns it on with a test push', async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.type(
      await screen.findByRole('textbox', { name: 'Bark push URL' }),
      'https://api.day.app/DEVICE1',
    );
    await user.type(
      screen.getByRole('textbox', { name: 'Phone name' }),
      'Fixture Phone',
    );
    await user.click(screen.getByRole('button', { name: 'Add phone' }));

    expect(calls).toContainEqual([
      'alerts-channel-add',
      {
        target: 'https://api.day.app/DEVICE1',
        label: 'Fixture Phone',
        appUrl: window.location.origin,
      },
    ]);
    const panel = await screen.findByRole('region', {
      name: 'Encryption key for Bark',
    });
    expect(panel).toHaveTextContent(KEY);
    expect(panel).toHaveTextContent('i'.repeat(12));
    expect(panel).toHaveTextContent('Choose AES256 and mode GCM.');
    const row = await screen.findByRole('listitem', { name: 'Fixture Phone' });
    expect(row).toHaveTextContent('waiting for a test push');

    await user.click(
      within(panel).getByRole('button', { name: 'I have typed it into Bark' }),
    );
    expect(screen.queryByText(KEY)).not.toBeInTheDocument();

    await user.click(
      within(row).getByRole('button', { name: 'Send test push' }),
    );
    expect(await within(row).findByRole('status')).toHaveTextContent(
      'Decryption Failed',
    );
    expect(
      await screen.findByText('Test push sent just now.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('listitem', { name: 'Fixture Phone' }),
    ).toHaveTextContent('on');
  });

  it('says what a refused push URL should look like, and adds nothing', async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.type(
      await screen.findByRole('textbox', { name: 'Bark push URL' }),
      'http://bark.test/DEVICE1',
    );
    await user.click(screen.getByRole('button', { name: 'Add phone' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Paste the push URL Bark shows',
    );
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(channels).toEqual([]);
  });

  it('says only the server owner can use another Bark server', async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.type(
      await screen.findByRole('textbox', { name: 'Bark push URL' }),
      'https://bark.home.test/DEVICE1',
    );
    await user.click(screen.getByRole('button', { name: 'Add phone' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Only the server owner can use a Bark server other than api.day.app.',
    );
  });

  it('says why a phone on another Bark server stopped getting pushes', async () => {
    channels = [
      {
        id: 'c1',
        kind: 'bark',
        label: 'Fixture Phone',
        state: 'active',
        createdAt: new Date().toISOString(),
        lastSuccessAt: null,
        lastDelivery: {
          kind: 'alert',
          state: 'suppressed',
          at: new Date().toISOString(),
          errorCode: 'BARK_SERVER_OWNER_ONLY',
        },
      },
    ];
    renderSettings();
    expect(
      await screen.findByText(
        /not sent: only the server owner can use this Bark server\./,
      ),
    ).toBeInTheDocument();
  });

  it('saves quiet hours with the timezone, and none', async () => {
    const user = userEvent.setup();
    renderSettings();
    const quiet = await screen.findByRole('button', { name: 'Quiet hours' });
    expect(quiet).toHaveTextContent('22:00 to 07:00');
    await user.click(quiet);
    await user.click(
      await screen.findByRole('button', { name: '23:00 to 08:00' }),
    );
    expect(calls).toContainEqual([
      'alerts-settings-set',
      {
        person: {
          quietHours: { start: '23:00', end: '08:00' },
          timezone: 'America/Chicago',
        },
      },
    ]);
    await user.click(screen.getByRole('button', { name: 'Quiet hours' }));
    await user.click(await screen.findByRole('button', { name: 'None' }));
    expect(settings.person.quietHours).toBeNull();
    expect(screen.getByText(/In America\/Chicago/)).toBeInTheDocument();
  });

  it('switches the lock screen to generic text', async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(
      await screen.findByRole('button', { name: 'Lock screen' }),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Generic text' }),
    );
    expect(settings.person.lockScreen).toBe('generic');
  });

  it('shows nothing when the server does not serve this budget', async () => {
    refuse = 'unauthorized';
    renderSettings();
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(screen.queryByText('Phone notifications')).not.toBeInTheDocument();
  });
});
