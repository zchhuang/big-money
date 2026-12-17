import { MemoryRouter } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type { PayeeNameSuggestions } from '@actual-app/core/server/payees/suggest-names';
import type { AiSettings } from '@actual-app/core/types/models';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { createTestAppStore, TestProviders } from '#mocks';

import { SuggestNamesModal } from './SuggestNamesModal';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const FOUND: PayeeNameSuggestions = {
  suggestions: [
    {
      name: 'Blue Bottle Coffee',
      payees: [
        { id: 'p-btl', name: 'Blue Btl', bankNames: ['SQ *BLUE BTL 0423'] },
        { id: 'p-oak', name: 'BLUEBOTTLE OAK', bankNames: ['BLUEBOTTLE OAK'] },
      ],
    },
    {
      name: 'Whole Foods Market',
      payees: [
        { id: 'p-mkt', name: 'WHOLEFDS MKT', bankNames: ['WHOLEFDS MKT'] },
      ],
    },
    {
      name: 'Target',
      payees: [{ id: 'p-tgt', name: 'TRGT', bankNames: ['TRGT'] }],
    },
  ],
  left: [
    { id: 'p-a', why: 'unsure' },
    { id: 'p-b', why: 'unsure' },
    { id: 'p-c', why: 'withheld' },
  ],
  stopped: null,
};

const SETTINGS: AiSettings = {
  enabled: true,
  provider: 'gemini',
  geminiTier: 'free',
  geminiModel: 'fixture-model',
  localAddress: null,
  localModel: null,
  dailyCap: 100,
  freeMerchantConsent: true,
  sendAllNames: false,
  hasGeminiKey: true,
  canUseLocal: true,
  usage: { today: 0, month: 0 },
};

function open(found: PayeeNameSuggestions, changed: Partial<AiSettings> = {}) {
  const calls: Array<{ name: string; args: unknown }> = [];
  vi.mocked(send).mockImplementation((async (name: string, args?: unknown) => {
    calls.push({ name, args });
    if (name === 'inference-settings-get') {
      return { data: { ...SETTINGS, ...changed } };
    }
    if (name === 'payees-suggest-names') return found;
    if (name === 'payees-apply-names') return { named: 2 };
    return undefined;
  }) as typeof send);
  const store = createTestAppStore();
  render(
    <TestProviders store={store}>
      <MemoryRouter>
        <SuggestNamesModal />
      </MemoryRouter>
    </TestProviders>,
  );
  const sent = (name: string) =>
    calls.filter(call => call.name === name).map(call => call.args);
  return { store, sent };
}

describe('SuggestNamesModal', () => {
  it('uses names as the owner left them, without the dismissed and unchecked ones', async () => {
    const user = userEvent.setup();
    const { store, sent } = open(FOUND);
    await user.click(await screen.findByRole('button', { name: 'Ask AI' }));
    const name = await screen.findByLabelText(
      'New name for Blue Btl, BLUEBOTTLE OAK',
    );
    // What the bank sent stays in view.
    screen.getByText('SQ *BLUE BTL 0423, BLUEBOTTLE OAK');
    screen.getByText(/AI did not know 2 payees/);
    screen.getByText(/^1 payee was not sent to AI/);
    await user.clear(name);
    await user.type(name, 'Blue Bottle');
    await user.click(
      screen.getByLabelText('Dismiss the suggestion for WHOLEFDS MKT'),
    );
    await user.click(screen.getByLabelText('Use the name for TRGT'));
    await user.click(screen.getByRole('button', { name: 'Use 1 name' }));

    await waitFor(() =>
      expect(sent('payees-apply-names')).toEqual([
        { names: [{ name: 'Blue Bottle', payeeIds: ['p-btl', 'p-oak'] }] },
      ]),
    );
    expect(sent('preferences/save')).toEqual([
      { id: 'dismissed-payee-name:p-mkt', value: 'true' },
    ]);
    await waitFor(() =>
      expect(store.getState().notifications.notifications).toMatchObject([
        { message: 'Renamed 2 payees.', button: { title: 'Undo' } },
      ]),
    );
  });

  it('brings a dismissed suggestion back', async () => {
    const user = userEvent.setup();
    const { sent } = open(FOUND);
    await user.click(await screen.findByRole('button', { name: 'Ask AI' }));
    await user.click(
      await screen.findByLabelText('Dismiss the suggestion for TRGT'),
    );
    screen.getByRole('button', { name: 'Use 2 names' });
    await user.click(
      screen.getByLabelText('Bring back the suggestion for TRGT'),
    );
    screen.getByRole('button', { name: 'Use 3 names' });
    expect(sent('preferences/save').at(-1)).toEqual({
      id: 'dismissed-payee-name:p-tgt',
      value: 'false',
    });
  });

  it.each([
    [
      'free Google',
      {},
      [/Google's Gemini/, /recognizes.*people may read them/],
    ],
    [
      'paid Google with every name',
      { geminiTier: 'paid', sendAllNames: true },
      [/Google's Gemini/, /people's names.*are included\.$/],
    ],
    [
      'a local model',
      { provider: 'local' },
      [/your own AI server/, /between people are left out\.$/],
    ],
  ] satisfies Array<[string, Partial<AiSettings>, RegExp[]]>)(
    'says what goes to %s, and asks nothing before the owner does',
    async (_who, changed, texts) => {
      const { sent } = open(FOUND, changed);
      await screen.findByRole('button', { name: 'Ask AI' });
      for (const text of texts) screen.getByText(text);
      expect(sent('payees-suggest-names')).toEqual([]);
    },
  );

  it.each([
    [
      'AI is off',
      { enabled: false },
      'AI is off. Turn it on in Settings to get names suggested.',
    ],
    [
      'the owner has not allowed it',
      { freeMerchantConsent: false },
      'AI needs your permission in Settings before it may see business names.',
    ],
  ])(
    'cannot ask while %s, and offers Settings',
    async (_why, changed, text) => {
      open(FOUND, changed);
      await screen.findByText(text);
      screen.getByRole('button', { name: 'Open Settings' });
      expect(screen.queryByRole('button', { name: 'Ask AI' })).toBeNull();
    },
  );

  it('says why the AI stopped', async () => {
    const user = userEvent.setup();
    open({
      suggestions: [],
      left: [],
      stopped: { reason: 'rate-limited', problem: 'daily-cap' },
    });
    await user.click(await screen.findByRole('button', { name: 'Ask AI' }));
    await screen.findByText(
      "Today's limit of AI calls is used up. Try again tomorrow.",
    );
    expect(screen.queryByText('No new names to suggest.')).toBeNull();
  });
});
