import { MemoryRouter } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type { PayeeNameSuggestions } from '@actual-app/core/server/payees/suggest-names';
import type { AiSettings } from '@actual-app/core/types/models';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { payeeQueries } from '#payees';

import { ManagePayees } from './ManagePayees';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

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

const FOUND: PayeeNameSuggestions = {
  suggestions: [
    {
      name: 'Blue Bottle Coffee',
      payees: [{ id: 'p-btl', name: 'Blue Btl', bankNames: ['BLUE BTL'] }],
    },
  ],
  left: [
    { id: 'p-tidied', why: 'unsure' },
    { id: 'p-unknown', why: 'unsure' },
    { id: 'p-check', why: 'names-anyone' },
  ],
  stopped: null,
};

type Replies = {
  settings?: Partial<AiSettings>;
  found?: () => Promise<PayeeNameSuggestions>;
  applied?: { named: number; joined: number; payeeIds: string[] };
  tidied?: { tidied: number; shared: number };
};

function open({
  settings = {},
  found = async () => FOUND,
  applied = { named: 2, joined: 1, payeeIds: ['p-btl', 'p-tidied'] },
  tidied = { tidied: 0, shared: 0 },
}: Replies = {}) {
  const calls: Array<{ name: string; args: unknown }> = [];
  vi.mocked(send).mockImplementation((async (name: string, args?: unknown) => {
    calls.push({ name, args });
    if (name === 'inference-settings-get') {
      return { data: { ...SETTINGS, ...settings } };
    }
    if (name === 'payees-suggest-names') return found();
    if (name === 'payees-apply-names') return applied;
    return undefined;
  }) as typeof send);
  const store = createTestAppStore();
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(payeeQueries.tidied().queryKey, tidied);
  const view = render(
    <TestProviders store={store} queryClient={queryClient}>
      <MemoryRouter>
        <ManagePayees
          payees={[]}
          ruleCounts={new Map()}
          orphanedPayees={[]}
          initialSelectedIds={[]}
          onBatchChange={vi.fn()}
          onViewRules={vi.fn()}
          onCreateRule={vi.fn()}
          onMerge={vi.fn()}
        />
      </MemoryRouter>
    </TestProviders>,
  );
  const sent = (name: string) =>
    calls.filter(call => call.name === name).map(call => call.args);
  return { ...view, store, sent };
}

const press = async () =>
  userEvent.setup().click(screen.getByRole('button', { name: 'Rename all' }));

describe('Rename all', () => {
  it('says what it sends first, then uses every name and says what is left', async () => {
    const { store, sent } = open();
    await screen.findByText(/Google's Gemini.*people may read them/);
    expect(sent('payees-suggest-names')).toEqual([]);

    await press();
    await screen.findByText(
      'Renamed 2 payees. 1 of them joined another payee. 2 kept their names. AI did not know 1. Checks, transfers and payment apps are left for you to name: 1.',
    );
    expect(sent('payees-suggest-names')).toEqual([{ isUnseen: true }]);
    expect(sent('payees-apply-names')).toEqual([
      {
        names: [{ name: 'Blue Bottle Coffee', payeeIds: ['p-btl'] }],
        isAll: true,
      },
    ]);
    expect(store.getState().notifications.notifications).toMatchObject([
      { message: 'Renamed 2 payees.', button: { title: 'Undo' } },
    ]);
  });

  it('still tidies names with AI off, and says that AI is off', async () => {
    const { sent } = open({
      settings: { enabled: false },
      found: async () => ({
        suggestions: [],
        left: [{ id: 'p-tidied', why: 'stopped' }],
        stopped: { reason: 'off', problem: null },
      }),
      applied: { named: 1, joined: 0, payeeIds: ['p-tidied'] },
    });
    await screen.findByText(/^Rename all replaces/);
    expect(screen.queryByText(/It sends/)).toBeNull();
    await press();
    await screen.findByText(/^Renamed 1 payee\. AI is off\./);
    screen.getByRole('link', { name: 'Open Settings' });
    expect(sent('payees-apply-names')).toEqual([{ names: [], isAll: true }]);
  });

  it('changes nothing for someone who left before the answer', async () => {
    let answer: (found: PayeeNameSuggestions) => void = () => undefined;
    const { sent, unmount } = open({
      found: () => new Promise(resolve => (answer = resolve)),
    });
    await press();
    await screen.findByRole('button', { name: 'Renaming…' });
    unmount();
    answer(FOUND);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(sent('payees-apply-names')).toEqual([]);
  });

  it('shows what was tidied unasked, and takes it back', async () => {
    const { sent } = open({ tidied: { tidied: 5, shared: 2 } });
    await screen.findByText('5 names were tidied for you.');
    screen.getByText(/^2 payees keep the bank's wording/);
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Undo the tidied names' }));
    await waitFor(() => expect(sent('payees-tidied-undo')).toHaveLength(1));
  });
});
