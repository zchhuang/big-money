import { send } from '@actual-app/core/platform/client/connection';
import type {
  MarketDataSettings,
  MarketDataSettingsChange,
} from '@actual-app/core/types/models';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TestProviders } from '#mocks';

import { MarketData } from './MarketData';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const KEY = 'fixture-tiingo-key-0001';

let server: MarketDataSettings;
let sent: Array<[string, unknown]>;
let refuseWith: string | null;

beforeEach(() => {
  server = { hasTiingoKey: false, hasAlphaVantageKey: false };
  sent = [];
  refuseWith = null;
  vi.mocked(send).mockImplementation((async (name: string, args?: unknown) => {
    if (name === 'market-data-settings-get') return { data: server };
    sent.push([name, args]);
    if (name === 'market-data-settings-set') {
      if (refuseWith) return { error: refuseWith };
      const change = args as MarketDataSettingsChange;
      if (change.tiingoKey !== undefined) {
        server = { ...server, hasTiingoKey: change.tiingoKey !== null };
      }
      return { data: server };
    }
    throw new Error(`unexpected ${name}`);
  }) as typeof send);
});

function open() {
  render(<MarketData />, { wrapper: TestProviders });
  return userEvent.setup();
}

describe('MarketData', () => {
  it('saves a Tiingo key, then shows only that one is saved, and removes it', async () => {
    const user = open();
    const input = await screen.findByLabelText('Tiingo API key');
    await user.type(input, KEY);
    await user.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(sent).toEqual([['market-data-settings-set', { tiingoKey: KEY }]]);
    expect(
      await screen.findByText(
        'A key is saved, encrypted on the server. It is never shown again.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Tiingo API key')).toHaveValue('');
    expect(document.body.textContent).not.toContain(KEY);

    await user.click(screen.getByRole('button', { name: 'Remove key' }));
    expect(sent.at(-1)).toEqual([
      'market-data-settings-set',
      { tiingoKey: null },
    ]);
  });

  it('says why a key was refused, beside that key', async () => {
    refuseWith = 'secrets-key-missing';
    const user = open();
    await user.type(await screen.findByLabelText('Tiingo API key'), KEY);
    await user.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The server needs its encryption key (PLAID_ENCRYPTION_KEY)',
    );
  });
});
