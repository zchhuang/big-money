import { send } from '@actual-app/core/platform/client/connection';
import type { ReviewQueueItem } from '@actual-app/core/server/categorization/app';
import type {
  RefundCandidate,
  RefundReviewItem,
} from '@actual-app/core/server/financial-sync/refunds';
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

// Refunds and repayments in the review queue, and "Pays back…" on the
// category queue's inflows, inside the real page. Only the budget's engine
// (`send`) is stood in for.
vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

const today = monthUtils.currentDay();
function refund(
  matchId: string,
  state: RefundReviewItem['state'],
  {
    kind = 'refund',
    share = 1,
    amount = 8000,
    appliedAt = null,
  }: {
    kind?: 'refund' | 'reimbursement';
    share?: number;
    amount?: number;
    appliedAt?: string | null;
  } = {},
): RefundReviewItem {
  const side = (id: string) => ({
    canonicalId: id,
    actualTransactionId: id,
    importedId: `big-money:${id}`,
    account: 'card',
  });
  return {
    entry: {
      matchId,
      revision: 3,
      kind,
      status: state.kind === 'proposed' ? 'proposed' : 'linked',
      decidedBy: 'automatic',
      signals: ['same-counterparty'],
      share,
      unique: true,
      purchase: side(`${matchId}-buy`),
      inflow: side(`${matchId}-back`),
      appliedHere: state.kind === 'applied',
      appliedAt,
    },
    state,
    purchase: {
      id: `${matchId}-buy`,
      account: 'card',
      date: monthUtils.subDays(today, 10),
      amount: -8000,
      payee: 'Fixture Outfitters',
      category: 'clothing',
    },
    inflow: {
      id: `${matchId}-back`,
      account: 'card',
      date: today,
      amount,
      payee: kind === 'refund' ? 'Fixture Outfitters' : 'Fixture Friend',
      category: state.kind === 'applied' ? 'clothing' : null,
    },
  };
}
function queueItem(
  id: string,
  merchant: string,
  amount: number,
): ReviewQueueItem {
  return {
    id,
    account: 'card',
    payee: `payee-${id}`,
    merchant,
    amount,
    date: today,
    category: null,
    eligible: true,
    notes: null,
    parentId: null,
    transactionId: id,
    fingerprint: id,
    state: 'pending',
    attempts: 0,
  };
}
function candidate(id: string, share: number, amount: number): RefundCandidate {
  return {
    canonicalId: id,
    share,
    purchase: {
      id: `row-${id}`,
      account: 'card',
      date: monthUtils.subDays(today, 5),
      amount,
      payee: `Fixture ${id}`,
      category: 'dining',
    },
  };
}

type Calls = { name: string; args: unknown }[];
function serve(
  review: unknown,
  overrides: Record<string, (args: unknown) => unknown> = {},
) {
  const listOf = typeof review === 'function' ? review : () => review;
  const calls: Calls = [];
  vi.mocked(send).mockImplementation((async (name: string, args?: unknown) => {
    calls.push({ name, args });
    if (overrides[name]) return overrides[name](args);
    switch (name) {
      case 'categorization-queue':
        return { items: [], undo: null };
      case 'financial-transfers-review':
        return { data: [] };
      case 'financial-refunds-review':
        return listOf();
      case 'financial-refund-decide':
        return { data: { revision: 4, applied: true } };
      case 'get-categories':
        return {
          grouped: [],
          list: [
            { id: 'clothing', name: 'Clothing', group: 'g' },
            { id: 'dining', name: 'Dining out', group: 'g' },
          ],
        };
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
    { id: 'card', name: 'Fixture card' } as AccountEntity,
  ]);
  render(
    <TestProviders store={store} queryClient={queryClient}>
      <ReviewQueuePage />
    </TestProviders>,
  );
}
async function rowOf(text: string) {
  const list = await screen.findByRole('list', {
    name: 'Refunds and repayments',
  });
  const row = within(list)
    .getAllByRole('listitem')
    .find(r => within(r).queryByText(text));
  if (!row) throw new Error(`no row with ${text}`);
  return row;
}

beforeEach(() => vi.mocked(send).mockReset());

describe('Refunds and repayments in the review queue', () => {
  it('stays hidden for a budget the financial server does not serve', async () => {
    const calls = serve({ error: 'unauthorized' });
    renderPage();
    await waitFor(() =>
      expect(calls.map(c => c.name)).toContain('financial-refunds-review'),
    );
    expect(await screen.findByText('Nothing to review')).toBeInTheDocument();
    expect(
      screen.queryByText('Refunds and repayments'),
    ).not.toBeInTheDocument();
  });

  it('shows what each match needs, and hides automatic ones applied over 30 days ago', async () => {
    serve({
      data: [
        refund(
          'applied',
          { kind: 'applied' },
          {
            amount: 2500,
            appliedAt: `${today}T09:00:00.000Z`,
          },
        ),
        refund(
          'repay',
          { kind: 'proposed' },
          {
            kind: 'reimbursement',
            share: 2,
            amount: 4000,
          },
        ),
        refund(
          'held',
          { kind: 'held', reason: 'purchase-uncategorized' },
          {
            amount: 6000,
          },
        ),
        refund(
          'old',
          { kind: 'applied' },
          {
            amount: 9900,
            appliedAt: `${monthUtils.subDays(today, 31)}T09:00:00.000Z`,
          },
        ),
      ],
    });
    renderPage();

    expect(await screen.findByText('1 needs a decision')).toBeInTheDocument();
    const rows = within(
      await screen.findByRole('list', { name: 'Refunds and repayments' }),
    ).getAllByRole('listitem');
    // Waiting for the user first, then held, then applied.
    expect(rows.map(r => r.textContent)).toEqual([
      expect.stringContaining('? pays back'),
      expect.stringContaining('the purchase has no category'),
      expect.stringContaining('in Clothing'),
    ]);

    const repay = await rowOf('? pays back');
    expect(within(repay).getByText('Fixture Friend')).toBeInTheDocument();
    expect(
      within(repay).getByText(/half of Fixture Outfitters/),
    ).toBeInTheDocument();
    expect(within(repay).getByText('+40.00')).toBeInTheDocument();
    expect(
      within(repay).getByRole('button', { name: /^Match: Fixture Friend/ }),
    ).toBeInTheDocument();
    expect(
      within(repay).getByRole('button', { name: /^Not a repayment:/ }),
    ).toBeInTheDocument();

    const applied = await rowOf('in Clothing');
    expect(
      within(applied).getByRole('button', { name: /^Unmatch:/ }),
    ).toBeInTheDocument();
    expect(screen.queryByText('+99.00')).not.toBeInTheDocument();
  });

  it('matches a proposal, then Undo puts back what it was', async () => {
    const calls = serve({
      data: [refund('proposed', { kind: 'proposed' })],
    });
    renderPage();

    await userEvent.click(
      within(await rowOf('? refund')).getByRole('button', {
        name: /^Match:/,
      }),
    );
    expect(
      await screen.findByText("Matched. It now has its purchase's category."),
    ).toBeInTheDocument();
    expect(calls).toContainEqual({
      name: 'financial-refund-decide',
      args: { matchId: 'proposed', revision: 3, decision: { kind: 'link' } },
    });

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Undone.')).toBeInTheDocument();
    expect(calls).toContainEqual({
      name: 'financial-refund-decide',
      args: {
        matchId: 'proposed',
        revision: 4,
        decision: {
          kind: 'restore',
          status: 'proposed',
          decidedBy: 'automatic',
        },
      },
    });
  });

  it('unmatches an automatic match', async () => {
    const calls = serve({
      data: [
        refund(
          'applied',
          { kind: 'applied' },
          {
            appliedAt: `${today}T09:00:00.000Z`,
          },
        ),
      ],
    });
    renderPage();

    await userEvent.click(
      within(await rowOf('in Clothing')).getByRole('button', {
        name: /^Unmatch:/,
      }),
    );
    expect(
      await screen.findByText('Unmatched. It has its own category back.'),
    ).toBeInTheDocument();
    expect(calls).toContainEqual({
      name: 'financial-refund-decide',
      args: { matchId: 'applied', revision: 3, decision: { kind: 'reject' } },
    });
  });

  it("says why the server refused, in the person's words", async () => {
    serve(
      { data: [refund('proposed', { kind: 'proposed' })] },
      {
        'financial-refund-decide': () => ({
          error: 'financial-refund-over-purchase',
        }),
      },
    );
    renderPage();

    await userEvent.click(
      within(await rowOf('? refund')).getByRole('button', { name: /^Match:/ }),
    );
    expect(
      await screen.findByText(
        'Not matched: the purchase is already paid back in full.',
      ),
    ).toBeInTheDocument();
  });
});

describe('Pays back… in the category queue', () => {
  const inflow = queueItem('t-back', 'Fixture Friend', 2500);
  const outflow = queueItem('t-buy', 'Fixture Grocer', -2500);

  it('is offered on money in only', async () => {
    serve(
      { data: [] },
      {
        'categorization-queue': () => ({
          items: [inflow, outflow],
          undo: null,
        }),
      },
    );
    renderPage();

    expect(
      await screen.findByRole('button', { name: 'Pays back…: Fixture Friend' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Pays back…/ })).toHaveLength(
      1,
    );
  });

  it('lists the purchases it could pay back, and matches the one picked; Undo takes it back', async () => {
    let queue = [inflow];
    const calls = serve(
      { data: [] },
      {
        'categorization-queue': () => ({ items: queue, undo: null }),
        'financial-refund-candidates': () => ({
          data: [candidate('Dinner', 2, -5000), candidate('Concert', 0, -9000)],
        }),
        'financial-refund-pick': () => {
          queue = [];
          return { data: { matchId: 'picked', revision: 1, applied: true } };
        },
        'financial-refund-decide': () => ({
          data: { revision: 2, applied: true },
        }),
      },
    );
    renderPage();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Pays back…: Fixture Friend' }),
    );
    const picker = await screen.findByRole('group', {
      name: 'Which purchase does this pay back?',
    });
    expect(calls).toContainEqual({
      name: 'financial-refund-candidates',
      args: { inflowId: 't-back' },
    });
    expect(within(picker).getByText('Fixture Dinner')).toBeInTheDocument();
    expect(within(picker).getByText('half')).toBeInTheDocument();
    expect(within(picker).getByText('part')).toBeInTheDocument();

    await userEvent.click(
      within(picker).getByRole('button', { name: 'Match: Fixture Dinner' }),
    );
    expect(
      await screen.findByText("Matched. It now has its purchase's category."),
    ).toBeInTheDocument();
    expect(calls).toContainEqual({
      name: 'financial-refund-pick',
      args: { purchaseId: 'row-Dinner', inflowId: 't-back' },
    });
    // Focus goes to the message, which has the Undo beside it.
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe(
        "Matched. It now has its purchase's category.",
      ),
    );
    // The queue reloads: categorized, the inflow leaves it.
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /^Pays back…/ }),
      ).not.toBeInTheDocument(),
    );

    queue = [inflow];
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(calls).toContainEqual({
      name: 'financial-refund-decide',
      args: { matchId: 'picked', revision: 1, decision: { kind: 'reject' } },
    });
    // Its own category back, the inflow is in the queue again.
    expect(
      await screen.findByRole('button', { name: 'Pays back…: Fixture Friend' }),
    ).toBeInTheDocument();
  });

  it('puts back a proposal the pick confirmed, rather than rejecting it, on Undo', async () => {
    // The server proposed this inflow for the purchase the user then picks:
    // the pick links that same match.
    const proposal = refund(
      'proposed',
      { kind: 'proposed' },
      {
        kind: 'reimbursement',
        share: 2,
      },
    );
    proposal.inflow.id = 't-back';
    const calls = serve(
      { data: [proposal] },
      {
        'categorization-queue': () => ({ items: [inflow], undo: null }),
        'financial-refund-candidates': () => ({
          data: [candidate('Dinner', 2, -5000)],
        }),
        'financial-refund-pick': () => ({
          data: { matchId: 'proposed', revision: 4, applied: true, held: null },
        }),
        'financial-refund-decide': () => ({
          data: { revision: 5, applied: true, held: null },
        }),
      },
    );
    renderPage();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Pays back…: Fixture Friend' }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Match: Fixture Dinner' }),
    );
    await screen.findByText("Matched. It now has its purchase's category.");
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(calls).toContainEqual({
      name: 'financial-refund-decide',
      args: {
        matchId: 'proposed',
        revision: 4,
        decision: {
          kind: 'restore',
          status: 'proposed',
          decidedBy: 'automatic',
        },
      },
    });
  });

  it('says when the budget holds the match instead of giving the category', async () => {
    serve(
      { data: [] },
      {
        'categorization-queue': () => ({ items: [inflow], undo: null }),
        'financial-refund-candidates': () => ({
          data: [candidate('Dinner', 2, -5000)],
        }),
        'financial-refund-pick': () => ({
          data: {
            matchId: 'picked',
            revision: 1,
            applied: true,
            held: 'purchase-uncategorized',
          },
        }),
      },
    );
    renderPage();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Pays back…: Fixture Friend' }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Match: Fixture Dinner' }),
    );
    expect(
      await screen.findByText(
        'Matched. Its category stays as it is for now: the purchase has no category.',
      ),
    ).toBeInTheDocument();
  });

  it('says when there is nothing to pick, and when the row is not from the bank', async () => {
    let answer: unknown = { data: [] };
    serve(
      { data: [] },
      {
        'categorization-queue': () => ({ items: [inflow], undo: null }),
        'financial-refund-candidates': () => answer,
      },
    );
    renderPage();

    const open = await screen.findByRole('button', {
      name: 'Pays back…: Fixture Friend',
    });
    await userEvent.click(open);
    expect(
      await screen.findByText(
        'No bank purchase of at least +25.00 in the 90 days before it.',
      ),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    answer = { error: 'financial-refund-not-bank-row' };
    await userEvent.click(open);
    expect(
      await screen.findByText(
        'Only transactions from a connected bank can be matched.',
      ),
    ).toBeInTheDocument();
  });
});
