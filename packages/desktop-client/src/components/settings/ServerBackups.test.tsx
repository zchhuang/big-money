import { send } from '@actual-app/core/platform/client/connection';
import type { ServerBackupSettings } from '@actual-app/core/types/models';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TestProviders } from '#mocks';

import { ServerBackups } from './ServerBackups';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const NO_KEY: ServerBackupSettings = {
  state: 'no-key',
  offBy: null,
  keyFrom: null,
  recipient: null,
  defaultFolder: true,
  offsite: false,
};

// The server: its settings, and what each call sent.
let server: ServerBackupSettings;
let sent: Array<[string, unknown]>;

beforeEach(() => {
  server = { ...NO_KEY };
  sent = [];
  vi.mocked(send).mockImplementation((async (name: string, args?: unknown) => {
    sent.push([name, args]);
    if (name === 'server-backups-get') return { data: server };
    if (name === 'server-backups-save-key') {
      const { recipient } = args as { recipient: string };
      server = { ...server, state: 'on', keyFrom: 'app', recipient };
      return { data: server };
    }
    if (name === 'server-backups-set-enabled') {
      const { enabled } = args as { enabled: boolean };
      server = enabled
        ? { ...server, state: server.recipient ? 'on' : 'no-key', offBy: null }
        : { ...server, state: 'off', offBy: 'app' };
      return { data: server };
    }
    throw new Error(`unexpected ${name}`);
  }) as typeof send);
});

afterEach(() => vi.unstubAllGlobals());

describe('ServerBackups', () => {
  it('lets the owner make a key, sends only its public half, and shows it to compare', async () => {
    vi.stubGlobal('isSecureContext', true);
    const user = userEvent.setup();
    render(<ServerBackups />, { wrapper: TestProviders });

    await user.click(
      await screen.findByRole('button', { name: 'Make a backup key' }),
    );
    const keyFile = await screen.findByRole('textbox', { name: 'Backup key' });
    await waitFor(() =>
      expect((keyFile as HTMLTextAreaElement).value).toContain(
        'AGE-SECRET-KEY-1',
      ),
    );
    const text = (keyFile as HTMLTextAreaElement).value;
    const recipient = /# public key: (age1\S+)/.exec(text)?.[1];
    const identity = /AGE-SECRET-KEY-1\S+/.exec(text)?.[0];

    // Not before the owner says the key is saved.
    const turnOn = screen.getByRole('button', { name: 'Turn on backups' });
    expect(turnOn).toBeDisabled();
    await user.click(
      screen.getByRole('checkbox', {
        name: 'I saved this key somewhere other than this server.',
      }),
    );
    await user.click(turnOn);

    expect(sent).toContainEqual(['server-backups-save-key', { recipient }]);
    expect(JSON.stringify(sent)).not.toContain(identity);
    // The step is gone, and the private key with it; the public key stays.
    expect(await screen.findByText(recipient ?? 'missing')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Backup key' })).toBeNull();
    expect(document.body.textContent).not.toContain(identity);
    expect(screen.getByRole('button', { name: 'Turn off' })).toBeVisible();
  });

  it('refuses to make a key over plain HTTP, and says how to go on', async () => {
    vi.stubGlobal('isSecureContext', false);
    const user = userEvent.setup();
    render(<ServerBackups />, { wrapper: TestProviders });

    await user.click(
      await screen.findByRole('button', { name: 'Make a backup key' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Open Big Money over HTTPS or in the desktop app to set up backups.',
    );
    expect(screen.queryByRole('textbox', { name: 'Backup key' })).toBeNull();
    expect(sent.map(([name]) => name)).toEqual(['server-backups-get']);
  });

  it("turns backups off and on, and says the switch is the server's under BACKUP=off", async () => {
    server = {
      ...NO_KEY,
      state: 'on',
      keyFrom: 'app',
      recipient: 'age1fixture',
    };
    const user = userEvent.setup();
    const { unmount } = render(<ServerBackups />, { wrapper: TestProviders });
    await user.click(await screen.findByRole('button', { name: 'Turn off' }));
    expect(sent).toContainEqual([
      'server-backups-set-enabled',
      { enabled: false },
    ]);
    await user.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect(sent).toContainEqual([
      'server-backups-set-enabled',
      { enabled: true },
    ]);
    unmount();

    server = { ...NO_KEY, state: 'off', offBy: 'env' };
    render(<ServerBackups />, { wrapper: TestProviders });
    expect(
      await screen.findByText(/Backups are off on the server \(BACKUP=off\)/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
  });

  it("says plainly that backups on the server's own disk do not survive losing it", async () => {
    server = {
      ...NO_KEY,
      state: 'on',
      keyFrom: 'app',
      recipient: 'age1fixture',
    };
    render(<ServerBackups />, { wrapper: TestProviders });
    expect(await screen.findByText(/not losing the disk/)).toBeInTheDocument();
  });

  it('is not there for anyone but the server owner', async () => {
    vi.mocked(send).mockResolvedValue({ error: 'not-owner' } as never);
    const { container } = render(<ServerBackups />, {
      wrapper: TestProviders,
    });
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
