import { MemoryRouter } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  ReviewQueue,
  ReviewQueueItem,
} from '@actual-app/core/server/categorization/app';
import type { AccountEntity } from '@actual-app/core/types/models';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { accountQueries } from '#accounts';
import {
  createTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';

import { ReviewQueuePage } from './ReviewQueuePage';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  listen: vi.fn(() => vi.fn()),
  unlisten: vi.fn(),
}));

function item(
  id: string,
  merchant: string,
  fields: Partial<ReviewQueueItem> = {},
): ReviewQueueItem {
  return {
    id,
    account: 'checking',
    payee: `payee-${id}`,
    merchant,
    amount: -1250,
    date: '2026-11-12',
    category: null,
    eligible: true,
    notes: null,
    parentId: null,
    transactionId: id,
    fingerprint: id,
    state: 'pending',
    attempts: 0,
    ...fields,
  };
}

const market = item('t-market', 'Corner market', {
  state: 'suggested',
  suggestion: {
    category: 'food',
    confidence: 1,
    explanation: 'Matches 2 approved corrections.',
    source: 'correction',
  },
});
const airline = item('t-air', 'Fixture Air', { amount: -42000 });
const refund = item('t-refund', 'Fixture refund', { amount: 1500 });

type Calls = { name: string; args: unknown }[];

function serve(
  queue: ReviewQueue,
  overrides: Record<string, () => Promise<unknown>> = {},
) {
  const calls: Calls = [];
  vi.mocked(send).mockImplementation((async (name: string, args?: unknown) => {
    calls.push({ name, args });
    if (overrides[name]) return overrides[name]();
    switch (name) {
      // Nothing held, so the held list's section stays out of the way.
      case 'financial-held-review':
        return { data: { asOf: new Date().toISOString(), rows: [] } };
      case 'categorization-queue':
        return queue;
      case 'categorization-approve':
        return {
          batch: 'b-new',
          applied: (args as { items: { id: string }[] }).items.map(i => i.id),
          failed: [],
        };
      case 'categorization-reject':
        return { failed: [] };
      case 'categorization-undo':
        return { undone: 1 };
      case 'get-categories':
        return {
          grouped: [],
          list: [
            { id: 'food', name: 'Groceries', group: 'g' },
            { id: 'travel', name: 'Travel', group: 'g' },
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
    { id: 'checking', name: 'Fixture checking' } as AccountEntity,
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

async function focusList() {
  const list = await screen.findByRole('listbox', {
    name: 'Transactions that need a category',
  });
  act(() => list.focus());
  return list;
}

beforeEach(() => vi.mocked(send).mockReset());

describe('ReviewQueuePage', () => {
  it('shows each row with its signed amount, account and decision', async () => {
    serve({ items: [market, refund], undo: null });
    renderPage();

    expect(await screen.findByText('2 need a category')).toBeInTheDocument();
    expect(screen.getByText('Groceries')).toBeInTheDocument();
    expect(screen.getByText('from your corrections')).toBeInTheDocument();
    expect(screen.getByText('? needs category')).toBeInTheDocument();
    expect(screen.getByText('−12.50')).toBeInTheDocument();
    expect(screen.getByText('+15.00')).toBeInTheDocument();
    expect(await screen.findAllByText('Fixture checking')).toHaveLength(2);
    // The one primary action accepts every suggestion.
    expect(
      screen.getByRole('button', { name: 'Accept 1 suggestion' }),
    ).toBeInTheDocument();
  });

  it('accepts and dismisses the focused suggestion from the keyboard', async () => {
    const calls = serve({ items: [market, airline], undo: null });
    renderPage();
    await focusList();

    await userEvent.keyboard('a');
    await waitFor(() =>
      expect(calls).toContainEqual({
        name: 'categorization-approve',
        args: { items: [{ id: 't-market' }] },
      }),
    );
    await userEvent.keyboard('d');
    await waitFor(() =>
      expect(calls).toContainEqual({
        name: 'categorization-reject',
        args: { ids: ['t-market'] },
      }),
    );
  });

  it('ignores action keys while the last change is still running', async () => {
    let finish: (() => void) | undefined;
    const calls = serve(
      { items: [market, airline], undo: null },
      {
        'categorization-approve': () =>
          new Promise(resolve => {
            finish = () => resolve({ batch: 'b', applied: [], failed: [] });
          }),
      },
    );
    renderPage();
    await focusList();

    await userEvent.keyboard('a');
    await userEvent.keyboard('a');
    await userEvent.keyboard('z');
    expect(calls.filter(c => c.name === 'categorization-approve')).toHaveLength(
      1,
    );
    expect(calls.some(c => c.name === 'categorization-undo')).toBe(false);
    act(() => finish?.());
  });

  it('leaves queue keys to a button that has focus', async () => {
    const calls = serve({ items: [market, airline], undo: null });
    renderPage();
    await focusList();

    // Tab into a row's controls: the keys are no longer the queue's.
    await userEvent.tab();
    expect(document.activeElement?.getAttribute('role')).not.toBe('listbox');
    await userEvent.keyboard('a');
    await userEvent.keyboard('d');
    expect(
      calls.filter(c => c.name.startsWith('categorization-')).map(c => c.name),
    ).toEqual(['categorization-queue']);
  });

  it('categorizes a selection with one explicit choice', async () => {
    const calls = serve({ items: [market, airline, refund], undo: null });
    const store = renderPage();
    await focusList();

    // Select the first and third rows, then categorize both.
    await userEvent.keyboard('x');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}x{Enter}');
    expect(screen.getByText('2 selected')).toBeInTheDocument();

    const modal = store.getState().modals.modalStack.at(-1);
    if (modal?.name !== 'category-autocomplete') {
      throw new Error('Expected the category picker');
    }
    act(() => modal.options.onSelect('travel', 'Travel'));

    await waitFor(() =>
      expect(calls).toContainEqual({
        name: 'categorization-approve',
        // The explicit choice applies to both, even the one with a suggestion.
        args: {
          items: [
            { id: 't-market', category: 'travel' },
            { id: 't-refund', category: 'travel' },
          ],
        },
      }),
    );
  });

  it('undoes only changes made on this visit, with the button and Cmd+Z', async () => {
    const calls = serve({
      items: [market, airline],
      undo: { batch: 'b-new', count: 1, split: false },
    });
    renderPage();
    await focusList();

    // A batch from an earlier visit is not offered, and Cmd+Z leaves it be.
    expect(await screen.findByText('2 need a category')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
    await userEvent.keyboard('{Meta>}z{/Meta}');
    await userEvent.keyboard('z');
    expect(calls.some(c => c.name === 'categorization-undo')).toBe(false);

    await userEvent.keyboard('a');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Undo 1 change' }),
    );
    await waitFor(() =>
      expect(calls).toContainEqual({
        name: 'categorization-undo',
        args: { batch: 'b-new' },
      }),
    );

    calls.length = 0;
    await userEvent.keyboard('{Meta>}z{/Meta}');
    await waitFor(() =>
      expect(calls).toContainEqual({
        name: 'categorization-undo',
        args: { batch: 'b-new' },
      }),
    );
  });

  it('splits a transaction into categorized parts that add up', async () => {
    const calls = serve({ items: [airline], undo: null });
    const store = renderPage();
    await focusList();
    await userEvent.keyboard('s');

    const first = screen.getByRole('textbox', { name: 'Amount of part 1' });
    await userEvent.type(first, '300');
    const choose = screen.getAllByRole('button', { name: 'Choose category' });
    for (const [index, category] of ['travel', 'food'].entries()) {
      await userEvent.click(
        screen.getAllByRole('button', { name: /Choose category|Travel/ })[
          index
        ],
      );
      const modal = store.getState().modals.modalStack.at(-1);
      if (modal?.name !== 'category-autocomplete') {
        throw new Error('Expected the category picker');
      }
      act(() => modal.options.onSelect(category, category));
    }
    expect(choose).toHaveLength(2);
    await userEvent.click(
      within(screen.getByRole('group', { name: 'Split into parts' })).getByRole(
        'button',
        { name: 'Split' },
      ),
    );

    await waitFor(() =>
      expect(calls).toContainEqual({
        name: 'categorization-split',
        args: {
          id: 't-air',
          lines: [
            { amount: -30000, category: 'travel' },
            { amount: -12000, category: 'food' },
          ],
        },
      }),
    );
  });

  it('says so when there is nothing to review', async () => {
    serve({ items: [], undo: null });
    renderPage();
    expect(await screen.findByText('Nothing to review')).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
