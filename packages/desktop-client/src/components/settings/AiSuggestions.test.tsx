import { send } from '@actual-app/core/platform/client/connection';
import type {
  AiSettings,
  AiSettingsChange,
} from '@actual-app/core/types/models';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TestProviders } from '#mocks';

import { AiSuggestions } from './AiSuggestions';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const KEY = 'fixture-gemini-key-0001';

// The server: its settings, what each call sent, and what a test gives.
let server: AiSettings;
let sent: Array<[string, unknown]>;
let refuseWith: string | null;
let testResult: unknown;

beforeEach(() => {
  server = {
    enabled: false,
    provider: 'gemini',
    geminiTier: 'free',
    geminiModel: 'gemini-3.1-flash-lite',
    localAddress: null,
    localModel: null,
    dailyCap: 100,
    freeMerchantConsent: false,
    sendAllNames: false,
    hasGeminiKey: false,
    canUseLocal: true,
    usage: { today: 0, month: 0 },
  };
  sent = [];
  refuseWith = null;
  vi.mocked(send).mockImplementation((async (name: string, args?: unknown) => {
    if (name === 'inference-settings-get') return { data: server };
    sent.push([name, args]);
    if (name === 'inference-settings-set') {
      if (refuseWith) return { error: refuseWith };
      const { geminiKey, ...rest } = args as AiSettingsChange;
      server = { ...server, ...rest };
      if (geminiKey !== undefined) server.hasGeminiKey = geminiKey !== null;
      return { data: server };
    }
    if (name === 'inference-test') return { data: testResult };
    throw new Error(`unexpected ${name}`);
  }) as typeof send);
});

function open() {
  render(<AiSuggestions />, { wrapper: TestProviders });
  return userEvent.setup();
}

describe('AiSuggestions', () => {
  it('starts off, asks for a key once on, and forgets the key once saved', async () => {
    const user = open();
    expect(
      await screen.findByText(
        'While this is off, nothing is sent to any model.',
      ),
    ).toBeVisible();
    expect(screen.queryByLabelText('Gemini API key')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Turn on' }));
    const test = await screen.findByRole('button', { name: 'Test' });
    expect(test).toBeDisabled();
    const field = screen.getByLabelText('Gemini API key');
    expect(field).toHaveAttribute('type', 'password');
    await user.type(field, `${KEY}{Enter}`);

    expect(await screen.findByText(/A key is saved/)).toBeVisible();
    expect(sent).toEqual([
      ['inference-settings-set', { enabled: true }],
      ['inference-settings-set', { geminiKey: KEY }],
    ]);
    expect(field).toHaveValue('');
    expect(test).toBeEnabled();
  });

  it('says what free means, and what the owner vouches for with paid', async () => {
    server = { ...server, enabled: true, hasGeminiKey: true };
    const user = open();
    expect(
      await screen.findByText(
        /people may read it, so business names go there only if you allow it/,
      ),
    ).toBeVisible();
    await user.click(screen.getByLabelText('Google project'));
    await user.click(await screen.findByRole('button', { name: 'Paid' }));
    expect(
      await screen.findByText(
        /still keeps it for a limited time, 55 days .* cannot check that a project is paid/,
      ),
    ).toBeVisible();
    expect(sent).toEqual([['inference-settings-set', { geminiTier: 'paid' }]]);
  });

  it("asks before business names go to Google's free tier, and lets it be taken back", async () => {
    server = { ...server, enabled: true, hasGeminiKey: true };
    const user = open();
    expect(
      await screen.findByText(
        /Nothing is sent until you allow it.* improve its products, and people may read it/,
      ),
    ).toBeVisible();
    expect(
      screen.getByText(/name of the business.*Never amounts, dates, balances/),
    ).toBeVisible();
    expect(
      screen.getByText(
        /Only businesses your bank connection recognizes.*Venmo or Zelle, are left out.*by hand or import.*on this device only/,
      ),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Allow' }));
    await user.click(
      await screen.findByRole('button', { name: 'Stop sending' }),
    );
    expect(await screen.findByRole('button', { name: 'Allow' })).toBeVisible();
    expect(sent).toEqual([
      ['inference-settings-set', { freeMerchantConsent: true }],
      ['inference-settings-set', { freeMerchantConsent: false }],
    ]);

    // A paid project has nothing to ask.
    await user.click(screen.getByLabelText('Google project'));
    await user.click(await screen.findByRole('button', { name: 'Paid' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull(),
    );
  });

  it('asks about names that can be a person only once told to, and after business names', async () => {
    server = { ...server, enabled: true, hasGeminiKey: true };
    const user = open();
    expect(
      await screen.findByText('Ask about every bank transaction'),
    ).toBeVisible();
    const allNames = () =>
      screen.getAllByRole('button', { name: /^Turn o/ })[1];
    expect(allNames()).toBeDisabled();
    expect(screen.getByText(/people's names.*Venmo, Zelle/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Allow' }));
    expect(
      await screen.findByText(/may use these names.*people may read them/),
    ).toBeVisible();
    await user.click(allNames());
    expect(
      await screen.findByText(/have every bank transaction asked about/),
    ).toBeVisible();
    await user.click(allNames());
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent.slice(1)).toEqual([
      ['inference-settings-set', { sendAllNames: true }],
      ['inference-settings-set', { sendAllNames: false }],
    ]);
  });

  it('tells a working test from a refused key and a limit, and drops the result once something changes', async () => {
    server = { ...server, enabled: true, hasGeminiKey: true };
    testResult = {
      status: 'ok',
      provenance: { model: 'gemini-3.1-flash-lite' },
    };
    const user = open();
    const test = await screen.findByRole('button', { name: 'Test' });
    await user.click(test);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'It works. gemini-3.1-flash-lite answered.',
    );

    testResult = {
      status: 'none',
      reason: 'unavailable',
      problem: 'key-refused',
    };
    await user.click(test);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Google refused the API key.',
    );

    testResult = {
      status: 'none',
      reason: 'rate-limited',
      problem: 'provider-quota',
    };
    await user.click(test);
    expect(
      await screen.findByText(/It resets at midnight Pacific time/),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(
      await screen.findByText(/nothing is sent to any model/),
    ).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(test).toBeDisabled();
  });

  it('keeps what was typed when the server refuses it, and says why', async () => {
    server = { ...server, enabled: true, provider: 'local' };
    refuseWith = 'local-address-not-private';
    const user = open();
    const address = await screen.findByLabelText('Server address');
    await user.type(address, 'https://8.8.8.8{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That address is on the public internet.',
    );
    expect(address).toHaveValue('https://8.8.8.8');
  });

  it('promises only where a local task goes, and says why a cloud model is refused', async () => {
    server = { ...server, enabled: true, provider: 'local' };
    refuseWith = 'cloud-model';
    const user = open();
    expect(
      await screen.findByText(/What that server does with it depends on/),
    ).toBeVisible();
    await user.type(
      screen.getByLabelText('Model'),
      'gpt-oss:120b-cloud{Enter}',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ollama runs that model in its own cloud',
    );
  });

  it('offers a local server only to the server owner', async () => {
    server = { ...server, enabled: true, canUseLocal: false };
    open();
    expect(await screen.findByLabelText('Gemini API key')).toBeVisible();
    expect(screen.queryByText('Model runs at')).toBeNull();
  });

  it('says what the server is missing when it cannot keep a key', async () => {
    vi.mocked(send).mockResolvedValue({ error: 'inference-no-key' } as never);
    open();
    expect(await screen.findByText(/PLAID_ENCRYPTION_KEY/)).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
