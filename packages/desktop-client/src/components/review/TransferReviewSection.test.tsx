import { MemoryRouter } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type { TransferReviewItem } from '@actual-app/core/server/financial-sync/transfers';
import * as monthUtils from '@actual-app/core/shared/months';
import type { AccountEntity } from '@actual-app/core/types/models';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { accountQueries } from '#accounts';
import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { ReviewQueuePage } from './ReviewQueuePage';

// The Transfers section of the review queue, inside the real page. Only the
// budget's engine (`send`) is stood in for.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const today = monthUtils.currentDay();
function transfer(
  matchId: string,
  state: TransferReviewItem['state'],
  {
    date = today,
    amount = 50000,
    inAccount = 'savings',
  }: { date?: string; amount?: number; inAccount?: string } = {},
): TransferReviewItem {
  const side = (id: string, account: string) => ({
    canonicalId: id,
    actualTransactionId: id,
    importedId: `big-money:${id}`,
    account,
  });
  return {
    entry: {
      matchId,
      revision: 3,
      status: state.kind === 'proposed' ? 'proposed' : 'linked',
      decidedBy: 'automatic',
      signals: ['description'],
      unique: true,
      out: side(`${matchId}-out`, 'checking'),
      in: side(`${matchId}-in`, inAccount),
      linkedHere: false,
      linkedAt: null,
    },
    state,
    out: {
      id: `${matchId}-out`,
      account: 'checking',
      date,
      amount: -amount,
      description: 'Online transfer',
      category: null,
    },
    in: {
      id: `${matchId}-in`,
      account: inAccount,
      date,
      amount,
      description: 'Deposit from checking',
      category: null,
    },
  };
}

// A card charge that funded a wallet payment, with the card's fee
// (W2.2 slice 3, milestone 4). The wallet side is the payment as the source
// has it: not a budget row until the match is linked.
function funding(matchId: string): TransferReviewItem {
  const base = transfer(matchId, { kind: 'proposed' }, { inAccount: 'venmo' });
  return {
    ...base,
    entry: {
      ...base.entry,
      out: { ...base.entry.out, account: 'card' },
      in: {
        canonicalId: `${matchId}-leg`,
        actualTransactionId: null,
        importedId: `big-money:funding:${matchId}`,
        account: 'venmo',
      },
      funding: {
        kind: 'card',
        fee: { code: 'USD', scale: 2, minor: '120' },
        wallet: { date: today, amount: 4000, description: 'Test Shop' },
      },
    },
    out: {
      ...base.out,
      account: 'card',
      amount: -4120,
      description: 'VENMO',
    },
    in: {
      id: `big-money:funding:${matchId}`,
      account: 'venmo',
      date: today,
      amount: 4000,
      description: 'Test Shop',
      category: null,
    },
    funding: { kind: 'card', fee: 120 },
  };
}

type Calls = { name: string; args: unknown }[];
function serve(
  review: unknown,
  overrides: Record<string, (args: unknown) => unknown> = {},
) {
  // A list, or a function giving the list for each load.
  const listOf = typeof review === 'function' ? review : () => review;
  const calls: Calls = [];
  vi.mocked(send).mockImplementation((async (name: string, args?: unknown) => {
    calls.push({ name, args });
    if (overrides[name]) return overrides[name](args);
    switch (name) {
      // Nothing held, so the held list's section stays out of the way.
      case 'financial-held-review':
        return { data: { asOf: new Date().toISOString(), rows: [] } };
      case 'categorization-queue':
        return { items: [], undo: null };
      case 'financial-transfers-review':
        return listOf();
      case 'financial-transfer-decide':
        return { data: { revision: 4, applied: true } };
      case 'financial-transfer-combine':
        return { data: null };
      case 'get-categories':
        return { grouped: [], list: [] };
      default:
        return null;
    }
  }) as typeof send);
  return calls;
}

function renderPage() {
  const store = createTestAppStore();
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(accountQueries.lists(), [
    { id: 'checking', name: 'Fixture checking' } as AccountEntity,
    { id: 'savings', name: 'Fixture savings' } as AccountEntity,
    { id: 'card', name: 'Fixture card' } as AccountEntity,
    { id: 'venmo', name: 'Fixture wallet' } as AccountEntity,
  ]);
  render(
    <TestProviders store={store} queryClient={queryClient}>
      <MemoryRouter>
        <ReviewQueuePage />
      </MemoryRouter>
    </TestProviders>,
  );
  return store;
}
async function rowOf(text: string) {
  const list = await screen.findByRole('list', {
    name: 'Transfers between your accounts',
  });
  const row = within(list)
    .getAllByRole('listitem')
    .find(r => within(r).queryByText(text));
  if (!row) throw new Error(`no row with ${text}`);
  return row;
}

beforeEach(() => vi.mocked(send).mockReset());

describe('Transfers in the review queue', () => {
  it('stays hidden for a budget the financial server does not serve', async () => {
    const calls = serve({ error: 'unauthorized' });
    renderPage();
    await waitFor(() =>
      expect(calls.map(c => c.name)).toContain('financial-transfers-review'),
    );
    expect(await screen.findByText('Nothing to review')).toBeInTheDocument();
    expect(screen.queryByText('Transfers')).not.toBeInTheDocument();
  });

  it('shows what each transfer needs, and hides automatic links older than 30 days', async () => {
    serve({
      data: [
        transfer('proposed', { kind: 'proposed' }),
        transfer(
          'waiting',
          { kind: 'held', reason: 'link-on-its-way' },
          {
            amount: 12000,
          },
        ),
        transfer('linked', { kind: 'linked' }, { amount: 7000 }),
        transfer(
          'old',
          { kind: 'linked' },
          {
            amount: 9900,
            date: monthUtils.subDays(today, 31),
          },
        ),
      ],
    });
    renderPage();

    expect(await screen.findByText('1 needs a decision')).toBeInTheDocument();
    const proposed = await rowOf('? transfer');
    expect(
      within(proposed).getByText('Fixture checking → Fixture savings'),
    ).toBeInTheDocument();
    expect(
      within(proposed).getByText('Online transfer · Deposit from checking'),
    ).toBeInTheDocument();
    expect(within(proposed).getByText('500.00')).toBeInTheDocument();
    expect(
      within(proposed).getByRole('button', { name: /^Link:/ }),
    ).toBeInTheDocument();

    const waiting = await rowOf('waiting for another device');
    expect(within(waiting).queryAllByRole('button')).toEqual([]);

    const linked = await rowOf('linked automatically');
    expect(
      within(linked).getByRole('button', { name: /^Unlink:/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText('99.00')).not.toBeInTheDocument();
  });

  it('shows a wallet payment a card paid for: the charge, the payment and the fee', async () => {
    serve({ data: [funding('fund')] });
    renderPage();

    const row = await rowOf('? funds a Fixture wallet payment');
    expect(
      within(row).getByText('Fixture card → Fixture wallet'),
    ).toBeInTheDocument();
    expect(
      within(row).getByText('fee 1.20 · VENMO · Test Shop'),
    ).toBeInTheDocument();
    // The card's charge: the payment and its fee.
    expect(within(row).getByText('41.20')).toBeInTheDocument();
    expect(
      within(row).getByRole('button', { name: /^Link:/ }),
    ).toBeInTheDocument();
    expect(
      within(row).getByRole('button', { name: /^Not a match:/ }),
    ).toBeInTheDocument();
    expect(
      within(row).queryByRole('button', { name: /^Not a transfer:/ }),
    ).not.toBeInTheDocument();
  });

  it('links a wallet payment to its card charge, then Undo puts it back to decide', async () => {
    const calls = serve({ data: [funding('fund')] });
    renderPage();

    await userEvent.click(
      within(await rowOf('? funds a Fixture wallet payment')).getByRole(
        'button',
        { name: /^Link:/ },
      ),
    );
    expect(await screen.findByText('Matched.')).toBeInTheDocument();
    expect(calls).toContainEqual({
      name: 'financial-transfer-decide',
      args: { matchId: 'fund', revision: 3, decision: { kind: 'link' } },
    });

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        name: 'financial-transfer-decide',
        args: {
          matchId: 'fund',
          revision: 4,
          decision: {
            kind: 'restore',
            status: 'proposed',
            decidedBy: 'automatic',
          },
        },
      }),
    );
  });

  it('says a wallet payment is not paid by that charge', async () => {
    const calls = serve({ data: [funding('fund')] });
    renderPage();

    await userEvent.click(
      within(await rowOf('? funds a Fixture wallet payment')).getByRole(
        'button',
        { name: /^Not a match:/ },
      ),
    );
    expect(await screen.findByText('Kept apart.')).toBeInTheDocument();
    expect(calls).toContainEqual({
      name: 'financial-transfer-decide',
      args: { matchId: 'fund', revision: 3, decision: { kind: 'reject' } },
    });
  });

  it('links a proposal, then Undo puts back what it was', async () => {
    const calls = serve({ data: [transfer('proposed', { kind: 'proposed' })] });
    renderPage();

    await userEvent.click(
      within(await rowOf('? transfer')).getByRole('button', { name: /^Link:/ }),
    );
    expect(
      await screen.findByText('Linked as a transfer.'),
    ).toBeInTheDocument();
    expect(calls).toContainEqual({
      name: 'financial-transfer-decide',
      args: { matchId: 'proposed', revision: 3, decision: { kind: 'link' } },
    });

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        name: 'financial-transfer-decide',
        args: {
          matchId: 'proposed',
          revision: 4,
          decision: {
            kind: 'restore',
            status: 'proposed',
            decidedBy: 'automatic',
          },
        },
      }),
    );
    expect(await screen.findByText('Undone.')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Undo' }),
    ).not.toBeInTheDocument();
  });

  it('drops an Undo the server can no longer do, so the one before it still works', async () => {
    const calls = serve(
      {
        data: [
          transfer('first', { kind: 'proposed' }),
          transfer('second', { kind: 'proposed' }),
        ],
      },
      {
        'financial-transfer-decide': (args: unknown) => {
          const { matchId, decision } = args as {
            matchId: string;
            decision: { kind: string };
          };
          if (decision.kind === 'restore' && matchId === 'second') {
            return { error: 'financial-transfer-changed' };
          }
          return { data: { revision: 4, applied: true } };
        },
      },
    );
    renderPage();

    await userEvent.click(
      (await screen.findAllByRole('button', { name: /^Link:/ }))[0],
    );
    await screen.findByText('Linked as a transfer.');
    await userEvent.click(
      (await screen.findAllByRole('button', { name: /^Link:/ }))[1],
    );
    await waitFor(() =>
      expect(
        calls.filter(c => c.name === 'financial-transfer-decide'),
      ).toHaveLength(2),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await screen.findByText(
      'This transfer changed since the list loaded. The list is up to date now.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await screen.findByText('Undone.');
    const undone = calls
      .filter(
        c =>
          c.name === 'financial-transfer-decide' &&
          (c.args as { decision: { kind: string } }).decision.kind ===
            'restore',
      )
      .map(c => (c.args as { matchId: string }).matchId);
    expect(undone).toEqual(['second', 'first']);
  });

  it('unlinks an automatic link', async () => {
    const calls = serve({ data: [transfer('linked', { kind: 'linked' })] });
    renderPage();

    await userEvent.click(
      within(await rowOf('linked automatically')).getByRole('button', {
        name: /^Unlink:/,
      }),
    );
    expect(
      await screen.findByText(
        'Unlinked. Both transactions are back as they were.',
      ),
    ).toBeInTheDocument();
    expect(calls).toContainEqual({
      name: 'financial-transfer-decide',
      args: { matchId: 'linked', revision: 3, decision: { kind: 'reject' } },
    });
  });

  it('says when the transfer changed since the list loaded, and keeps nothing to undo', async () => {
    serve(
      { data: [transfer('proposed', { kind: 'proposed' })] },
      {
        'financial-transfer-decide': () => ({
          error: 'financial-transfer-changed',
        }),
      },
    );
    renderPage();

    await userEvent.click(
      within(await rowOf('? transfer')).getByRole('button', {
        name: /^Not a transfer:/,
      }),
    );
    expect(
      await screen.findByText(
        'This transfer changed since the list loaded. The list is up to date now.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Undo' }),
    ).not.toBeInTheDocument();
  });

  it('deletes both rows of a transfer within one account only once confirmed', async () => {
    const calls = serve({
      data: [
        transfer('one', { kind: 'same-account' }, { inAccount: 'checking' }),
      ],
    });
    const store = renderPage();

    await userEvent.click(
      within(await rowOf('? within one account')).getByRole('button', {
        name: /^Delete both:/,
      }),
    );
    expect(calls.map(c => c.name)).not.toContain('financial-transfer-combine');
    const modal = store.getState().modals.modalStack.at(-1);
    if (modal?.name !== 'confirm-delete') throw new Error('no confirmation');
    modal.options.onConfirm();

    await waitFor(() =>
      expect(calls).toContainEqual({
        name: 'financial-transfer-combine',
        args: {
          matchId: 'one',
          revision: 3,
          action: { kind: 'delete' },
        },
      }),
    );
  });

  it('names each button with the transfer it acts on', async () => {
    serve({ data: [transfer('proposed', { kind: 'proposed' })] });
    renderPage();

    expect(
      await screen.findByRole('button', {
        name: 'Link: Fixture checking → Fixture savings, 500.00',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Not a transfer: Fixture checking → Fixture savings, 500.00',
      }),
    ).toBeInTheDocument();
  });

  it('moves focus to the next transfer when one leaves the list', async () => {
    let decided = false;
    const first = transfer('first', { kind: 'proposed' });
    const second = transfer('second', { kind: 'proposed' }, { amount: 7000 });
    serve(() => ({ data: decided ? [second] : [first, second] }), {
      'financial-transfer-decide': () => {
        decided = true;
        return { data: { revision: 4, applied: true } };
      },
    });
    renderPage();

    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Link: Fixture checking → Fixture savings, 500.00',
      }),
    );

    const next = await screen.findByRole('button', {
      name: 'Link: Fixture checking → Fixture savings, 70.00',
    });
    await waitFor(() => expect(next).toHaveFocus());
  });

  it('keeps the same live region when the last transfer leaves', async () => {
    let decided = false;
    serve(
      () => ({
        data: decided ? [] : [transfer('proposed', { kind: 'proposed' })],
      }),
      {
        'financial-transfer-decide': () => {
          decided = true;
          return { data: { revision: 4, applied: true } };
        },
      },
    );
    renderPage();
    await rowOf('? transfer');
    const region = screen
      .getAllByRole('status')
      .find(r => r.dataset.region === 'transfers');
    if (!region) throw new Error('no live region');

    await userEvent.click(screen.getByRole('button', { name: /^Link:/ }));

    await waitFor(() =>
      expect(region).toHaveTextContent('Linked as a transfer.'),
    );
    expect(region).toBeInTheDocument();
  });

  it('clears Undo after deleting both, so it cannot reverse an earlier decision', async () => {
    const calls = serve({
      data: [
        transfer('proposed', { kind: 'proposed' }),
        transfer('one', { kind: 'same-account' }, { inAccount: 'checking' }),
      ],
    });
    const store = renderPage();

    await userEvent.click(
      within(await rowOf('? transfer')).getByRole('button', {
        name: /^Link:/,
      }),
    );
    expect(
      await screen.findByRole('button', { name: 'Undo' }),
    ).toBeInTheDocument();

    await userEvent.click(
      within(await rowOf('? within one account')).getByRole('button', {
        name: /^Delete both:/,
      }),
    );
    const modal = store.getState().modals.modalStack.at(-1);
    if (modal?.name !== 'confirm-delete') throw new Error('no confirmation');
    modal.options.onConfirm();

    expect(
      await screen.findByText('Both transactions are deleted.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Undo' }),
    ).not.toBeInTheDocument();
    expect(calls.map(c => c.name)).not.toContain('financial-transfer-restore');
  });
});
