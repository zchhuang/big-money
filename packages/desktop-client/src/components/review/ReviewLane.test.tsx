import { MemoryRouter } from 'react-router';

import { listen, send } from '@actual-app/core/platform/client/connection';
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

import { ReviewLane } from './ReviewLane';
import { ReviewPairProvider, useReviewPair } from './ReviewPair';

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
      case 'categorization-ask-ai':
        return {
          changed: 0,
          hasMore: false,
          stopped: { reason: 'off', problem: null },
        };
      case 'categorization-approve':
        return {
          batch: 'b-new',
          applied: (args as { items: { id: string }[] }).items.map(i => i.id),
          failed: [],
          saved: [],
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

function renderPage(state?: { showAutomatic: boolean }) {
  const isAutomaticOpen = !!state?.showAutomatic;
  const store = createTestAppStore();
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(accountQueries.lists(), [
    { id: 'checking', name: 'Fixture checking' } as AccountEntity,
  ]);
  render(
    <TestProviders store={store} queryClient={queryClient}>
      <MemoryRouter initialEntries={[{ pathname: '/review', state }]}>
        <ReviewLane isAutomaticOpen={isAutomaticOpen} />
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

describe('ReviewLane', () => {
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
        // With what is on screen, so that nothing else can be applied.
        args: { items: [{ id: 't-market', shown: 'food' }], seen: true },
      }),
    );
    await userEvent.keyboard('d');
    await waitFor(() =>
      expect(calls).toContainEqual({
        name: 'categorization-reject',
        args: { items: [{ id: 't-market', shown: 'food' }] },
      }),
    );
  });

  it.each([
    [
      [{ payee: 'Fixture Market', category: 'Groceries' }],
      'Categorized 1 transaction. Fixture Market goes to Groceries from now on. You can change this in Rules.',
    ],
    [
      [
        { payee: 'Fixture Market', category: 'Groceries' },
        { payee: 'Fixture Air', category: 'Travel' },
      ],
      'Categorized 1 transaction. Saved the category of 2 payees for next time. You can change these in Rules.',
    ],
  ])('says what was saved for next time', async (saved, text) => {
    serve(
      { items: [market], undo: null },
      {
        'categorization-approve': async () => ({
          batch: 'b',
          applied: ['t-market'],
          failed: [],
          saved,
        }),
      },
    );
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Accept 1 suggestion' }),
    );
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('accepts every suggestion as shown, and says when one had changed', async () => {
    const flight = {
      ...airline,
      state: 'suggested' as const,
      suggestion: {
        category: 'travel',
        explanation: 'Suggested by fixture-model.',
        source: 'ai' as const,
      },
    };
    const queue: ReviewQueue = { items: [market, flight], undo: null };
    const calls = serve(queue, {
      'categorization-approve': async () => {
        // Meanwhile a rule took the AI's place.
        queue.items = [
          {
            ...flight,
            suggestion: {
              category: 'food',
              confidence: 1,
              explanation: 'One of your rules sets this category.',
              source: 'rule',
            },
          },
        ];
        return {
          batch: 'b',
          applied: ['t-market'],
          failed: [{ id: 't-air', error: 'suggestion-changed' }],
          saved: [],
        };
      },
    });
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Accept 2 suggestions' }),
    );
    expect(calls).toContainEqual({
      name: 'categorization-approve',
      args: {
        items: [
          { id: 't-market', shown: 'food' },
          { id: 't-air', shown: 'travel' },
        ],
        seen: true,
      },
    });
    expect(
      await screen.findByText(/suggestion changed before .* left as it was/),
    ).toBeInTheDocument();
    expect(screen.getByText('matches your rule')).toBeInTheDocument();
  });

  it('ignores action keys while the last change is still running', async () => {
    let finish: (() => void) | undefined;
    const calls = serve(
      { items: [market, airline], undo: null },
      {
        'categorization-approve': () =>
          new Promise(resolve => {
            finish = () =>
              resolve({ batch: 'b', applied: [], failed: [], saved: [] });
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
      calls
        .map(c => c.name)
        .filter(
          name =>
            name.startsWith('categorization-') &&
            name !== 'categorization-ask-ai' &&
            name !== 'categorization-automatic',
        ),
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
          seen: true,
        },
      }),
    );
  });

  it('selects from one row to another with Shift, and every row with Cmd+A', async () => {
    serve({ items: [market, airline, refund], undo: null });
    renderPage();
    const list = await focusList();
    const isSelected = () =>
      screen
        .getAllByRole('option')
        .map(row => row.getAttribute('aria-selected') === 'true');
    const box = (payee: string) =>
      screen.getByRole('checkbox', { name: `Select ${payee}` });

    const user = userEvent.setup();
    await user.click(box('Corner market'));
    await user.keyboard('{Shift>}');
    await user.click(box('Fixture refund'));
    expect(isSelected()).toEqual([true, true, true]);
    // Shift-clicking nearer shortens the range.
    await user.click(box('Fixture Air'));
    await user.keyboard('{/Shift}');
    expect(isSelected()).toEqual([true, true, false]);

    expect(list).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(isSelected()).toEqual([false, false, false]);
    await user.keyboard('{Meta>}a{/Meta}');
    expect(isSelected()).toEqual([true, true, true]);
  });

  it('leaves Cmd+A to a field that has focus', async () => {
    serve({ items: [market, airline], undo: null });
    renderPage();
    await focusList();
    await userEvent.keyboard('s');
    const [field] = await screen.findAllByRole('textbox');
    await userEvent.click(field);
    await userEvent.keyboard('{Meta>}a{/Meta}');
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();
  });

  it("undoes with the app's undo, from z, and reads the queue again after", async () => {
    const calls = serve({ items: [market, airline], undo: null });
    renderPage();
    await focusList();
    expect(await screen.findByText('2 need a category')).toBeInTheDocument();

    await userEvent.keyboard('a');
    await waitFor(() =>
      expect(calls.some(c => c.name === 'categorization-approve')).toBe(true),
    );
    // No Undo of its own: the app's undo takes the choice back.
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
    calls.length = 0;
    await userEvent.keyboard('z');
    await waitFor(() => expect(calls).toContainEqual({ name: 'undo' }));
    expect(calls.some(c => c.name === 'categorization-undo')).toBe(false);

    // What the undo put back is listed again.
    const onUndo = vi
      .mocked(listen)
      .mock.calls.filter(([name]) => name === 'undo-event')
      .map(([, callback]) => callback);
    expect(onUndo.length).toBeGreaterThan(0);
    calls.length = 0;
    act(() =>
      onUndo.forEach(callback =>
        callback({ messages: [], tables: [], meta: undefined } as never),
      ),
    );
    await waitFor(() =>
      expect(calls.some(c => c.name === 'categorization-queue')).toBe(true),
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

  it('shows the queue at once, then what the AI suggests, and says it is from AI', async () => {
    const queue: ReviewQueue = { items: [airline, refund], undo: null };
    let answer: ((pass: object) => void) | undefined;
    const calls = serve(queue, {
      'categorization-ask-ai': () =>
        new Promise(resolve => {
          answer = resolve;
        }),
    });
    renderPage();
    // Usable while the AI is still thinking.
    expect(await screen.findByText('2 need a category')).toBeInTheDocument();
    expect(await screen.findByText(/asking AI/)).toBeInTheDocument();
    expect(screen.getAllByText('? needs category')).toHaveLength(2);

    queue.items = [
      {
        ...airline,
        state: 'suggested',
        suggestion: {
          category: 'travel',
          explanation: 'Suggested by fixture-model.',
          source: 'ai',
          model: 'fixture-model',
        },
      },
      refund,
    ];
    act(() => answer?.({ changed: 1, hasMore: false, stopped: null }));
    expect(await screen.findByText('suggested by AI')).toBeInTheDocument();
    expect(screen.getByText('Travel')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/asking AI/)).toBeNull());
    // Shown, not applied.
    expect(calls.some(c => c.name === 'categorization-approve')).toBe(false);
  });

  it.each([
    ['not-allowed', 'consent-needed', /waiting for your permission/],
    ['rate-limited', 'daily-cap', /limit of AI calls is used up/],
    ['rate-limited', 'provider-quota', /after midnight Pacific/],
    ['unavailable', 'key-refused', /AI suggestions are not working/],
    ['unavailable', 'timeout', /not answering at the moment/],
    ['not-allowed', 'too-many-categories', /up to 300 categories/],
  ])(
    'notes %s (%s) without touching the queue',
    async (reason, problem, text) => {
      serve(
        { items: [market], undo: null },
        {
          'categorization-ask-ai': async () => ({
            changed: 0,
            hasMore: false,
            stopped: { reason, problem },
          }),
        },
      );
      renderPage();
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(screen.getByText('1 needs a category')).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Accept 1 suggestion' }),
      ).toBeEnabled();
    },
  );

  it.each([
    [
      'AI is off',
      async () => ({
        changed: 0,
        hasMore: false,
        stopped: { reason: 'off', problem: null },
      }),
    ],
    [
      'the server is out of reach',
      async () => ({
        changed: 0,
        hasMore: false,
        stopped: { reason: 'no-server', problem: 'network-failure' },
      }),
    ],
    ['asking fails', () => Promise.reject(new Error('fixture'))],
  ])('looks as it did without AI when %s', async (_name, pass) => {
    const calls = serve(
      { items: [market, airline], undo: null },
      { 'categorization-ask-ai': pass },
    );
    renderPage();
    expect(await screen.findByText('2 need a category')).toBeInTheDocument();
    await waitFor(() =>
      expect(calls.some(c => c.name === 'categorization-ask-ai')).toBe(true),
    );
    expect(screen.queryByText(/\bAI\b/)).toBeNull();
    expect(screen.getByText('from your corrections')).toBeInTheDocument();
  });

  it("says when a suggestion is from the owner's rule", async () => {
    serve({
      items: [
        {
          ...airline,
          state: 'suggested',
          suggestion: {
            category: 'travel',
            confidence: 1,
            explanation: 'One of your rules sets this category.',
            source: 'rule',
          },
        },
      ],
      undo: null,
    });
    renderPage();
    expect(await screen.findByText('matches your rule')).toBeInTheDocument();
  });

  const flight = {
    ...airline,
    state: 'suggested' as const,
    suggestion: {
      category: 'travel',
      explanation: 'Suggested by fixture-model.',
      source: 'ai' as const,
    },
  };

  it('categorizes everything it can in one press, and says what is left', async () => {
    const queue: ReviewQueue = { items: [market, airline, refund], undo: null };
    const calls = serve(queue);
    renderPage();
    const button = await screen.findByRole('button', {
      name: 'Categorize all',
    });
    // Two rounds, as for a long queue; the answer comes with the second.
    let round = 0;
    const answer = vi.mocked(send).getMockImplementation()!;
    vi.mocked(send).mockImplementation((async (
      name: string,
      args?: unknown,
    ) => {
      if (name !== 'categorization-ask-ai') {
        return answer(name as never, args as never);
      }
      calls.push({ name, args });
      round++;
      if (round === 2) queue.items = [market, flight, refund];
      return { changed: round - 1, hasMore: round < 2, stopped: null };
    }) as typeof send);

    await userEvent.click(button);
    expect(
      await screen.findByText(
        /^Categorized 2 transactions. 1 still needs a category/,
      ),
    ).toBeInTheDocument();
    const only = ['t-market', 't-air', 't-refund'];
    expect(
      calls.filter(c => c.name === 'categorization-ask-ai' && c.args),
    ).toEqual([
      { name: 'categorization-ask-ai', args: { only } },
      { name: 'categorization-ask-ai', args: { only } },
    ]);
    // One change, so that one Undo takes it back.
    expect(calls.filter(c => c.name === 'categorization-approve')).toEqual([
      {
        name: 'categorization-approve',
        args: {
          items: [
            { id: 't-market', shown: 'food' },
            { id: 't-air', shown: 'travel' },
          ],
        },
      },
    ]);
  });

  it('does not move the list under a press, which would lose the click', async () => {
    const scrolledTo: string[] = [];
    Element.prototype.scrollIntoView = function () {
      scrolledTo.push(this.id);
    };
    try {
      serve({ items: [market, airline, refund], undo: null });
      renderPage();
      const button = await screen.findByRole('button', {
        name: 'Categorize Fixture refund',
      });
      await userEvent.pointer({ keys: '[MouseLeft>]', target: button });
      expect(scrolledTo).toEqual([]);
      const rows = screen.getAllByRole('option');
      expect(rows[0]).not.toHaveAttribute('data-focused');
      expect(rows[2]).toHaveAttribute('data-focused');
      await userEvent.pointer({ keys: '[/MouseLeft]', target: button });

      // The keyboard still brings its row into view.
      await focusList();
      await userEvent.keyboard('{ArrowUp}');
      expect(scrolledTo).toEqual(['review-row-t-air']);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  it('categorizes one row, and leaves the others alone', async () => {
    serve({ items: [market, airline, refund], undo: null });
    renderPage();
    const button = await screen.findByRole('button', {
      name: 'Categorize Fixture Air',
    });
    // What the queue holds once the AI has answered.
    const after = serve({ items: [market, flight, refund], undo: null });
    await userEvent.click(button);
    expect(
      await screen.findByText('Categorized 1 transaction.'),
    ).toBeInTheDocument();
    expect(after).toContainEqual({
      name: 'categorization-ask-ai',
      args: { only: ['t-air'] },
    });
    expect(after.filter(c => c.name === 'categorization-approve')).toEqual([
      {
        name: 'categorization-approve',
        args: { items: [{ id: 't-air', shown: 'travel' }] },
      },
    ]);
  });

  it.each([
    [{}, /only looks at transactions from a linked bank/],
    [{ importedId: 'big-money:fee:1' }, /from a linked bank/],
    [{ importedId: 'big-money:1' }, /AI was not asked.*Open Settings/],
    [{ importedId: 'big-money:1', state: 'abstained' }, /was not sure/],
    [{ importedId: 'big-money:1', state: 'rejected' }, /you dismissed/],
    [{ importedId: 'big-money:1', state: 'retry' }, /no usable answer/],
  ] satisfies [Partial<ReviewQueueItem>, RegExp][])(
    'says on the row why Categorize left it, %o',
    async (fields, reason) => {
      const row = item('t-row', 'Fixture row', fields);
      serve(
        { items: [airline, row], undo: null },
        {
          'categorization-ask-ai': async () => ({
            changed: 0,
            hasMore: false,
            stopped: null,
          }),
        },
      );
      renderPage();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Categorize Fixture row' }),
      );
      const result = await screen.findByTestId('review-row-result');
      expect(result).toHaveTextContent(reason);
      expect(screen.getAllByRole('option')[1]).toContainElement(result);
    },
  );

  it('says on the row that AI is off, until the next action', async () => {
    serve({ items: [market, airline], undo: null });
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Categorize Fixture Air' }),
    );
    const result = await screen.findByTestId('review-row-result');
    expect(result).toHaveTextContent(/AI suggestions are off/);
    expect(result).toHaveTextContent(/Open Settings/);

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() =>
      expect(screen.queryByTestId('review-row-result')).not.toBeInTheDocument(),
    );
  });

  it('changes nothing when the AI is off, and says where to turn it on', async () => {
    const calls = serve({ items: [airline], undo: null });
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Categorize all' }),
    );
    expect(
      await screen.findByText(/AI suggestions are off/),
    ).toBeInTheDocument();
    expect(screen.getByText('1 still needs a category.')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Open Settings' }),
    ).toBeInTheDocument();
    expect(calls.some(c => c.name === 'categorization-approve')).toBe(false);
  });

  it('says so when there is nothing to review', async () => {
    serve({ items: [], undo: null });
    renderPage();
    expect(await screen.findByText('Nothing to review')).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

describe('categories an AI would add', () => {
  const market = item('t-a', 'Fixture Market', {
    state: 'abstained',
    newCategory: 'groceries',
  });
  const bakery = item('t-b', 'Fixture Bakery', {
    state: 'abstained',
    newCategory: 'groceries',
  });
  const gym = item('t-c', 'Fixture Gym', {
    state: 'abstained',
    newCategory: 'health',
  });

  it('adds one when asked, with the transactions shown for it and no others', async () => {
    const queue: ReviewQueue = { items: [market, bakery, gym], undo: null };
    const calls = serve(queue, {
      'categorization-add-category': async () => ({ id: 'new-groceries' }),
      'categorization-approve': async () => {
        queue.items = [gym];
        return {
          batch: 'b',
          applied: ['t-a', 't-b'],
          failed: [],
          saved: [],
        };
      },
    });
    renderPage();
    const region = await screen.findByRole('region', {
      name: 'New categories suggested by AI',
    });
    expect(region).toHaveTextContent(
      /Groceries2 transactions · Fixture Market, Fixture Bakery/,
    );
    expect(calls.map(c => c.name)).not.toContain('categorization-add-category');

    await userEvent.click(
      within(region).getByRole('button', { name: 'Add Groceries' }),
    );
    expect(
      await screen.findByText('Added Groceries and put 2 transactions in it.'),
    ).toBeInTheDocument();
    expect(calls).toContainEqual({
      name: 'categorization-add-category',
      args: { key: 'groceries' },
    });
    expect(calls).toContainEqual({
      name: 'categorization-approve',
      args: {
        items: [
          { id: 't-a', category: 'new-groceries' },
          { id: 't-b', category: 'new-groceries' },
        ],
      },
    });
    expect(
      screen.queryByRole('button', { name: 'Add Groceries' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add Health' }),
    ).toBeInTheDocument();
  });

  it('adds it under the name it was changed to, and Escape puts it back', async () => {
    const calls = serve(
      { items: [market, gym], undo: null },
      { 'categorization-add-category': async () => ({ id: 'new' }) },
    );
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Change the name Health' }),
    );
    await userEvent.keyboard('Wellness{Escape}');
    expect(
      screen.getByRole('button', { name: 'Change the name Health' }),
    ).toHaveFocus();
    expect(
      screen.getByRole('button', { name: 'Add Health' }),
    ).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Change the name Groceries' }),
    );
    await userEvent.keyboard('Food shop{Enter}');
    await userEvent.click(
      screen.getByRole('button', { name: 'Add Food shop' }),
    );
    await waitFor(() =>
      expect(calls).toContainEqual({
        name: 'categorization-add-category',
        args: { key: 'groceries', name: 'Food shop' },
      }),
    );
  });

  it('categorizes nothing when the category could not be added', async () => {
    const calls = serve(
      { items: [market], undo: null },
      { 'categorization-add-category': async () => ({ error: 'changed' }) },
    );
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Add Groceries' }),
    );
    expect(await screen.findByText(/That did not work/)).toBeInTheDocument();
    expect(calls.map(c => c.name)).not.toContain('categorization-approve');
  });

  it('links to the standard set when an AI passed with little to choose from', async () => {
    serve({ items: [item('t-d', 'Odd', { state: 'abstained' })], undo: null });
    renderPage();
    expect(
      await screen.findByRole('link', { name: 'See the standard categories' }),
    ).toHaveAttribute('href', '/settings/categories#standard-categories');
  });

  it.each([
    ['no AI has passed on anything', 2, 'pending' as const],
    ['there are enough categories', 8, 'abstained' as const],
  ])('does not mention few categories when %s', async (_, count, state) => {
    serve(
      { items: [item('t-d', 'Odd', { state })], undo: null },
      {
        'get-categories': async () => ({
          grouped: [],
          list: Array.from({ length: count }, (__, i) => ({
            id: `c${i}`,
            name: `Category ${i}`,
            group: 'g',
          })),
        }),
      },
    );
    renderPage();
    expect(await screen.findByText('1 needs a category')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole('link', { name: 'See the standard categories' }),
      ).not.toBeInTheDocument(),
    );
  });
});

describe('what was categorized for the person', () => {
  const batches = [
    {
      run: 'run-1',
      at: '2026-11-14T09:30:00.000Z',
      kind: 'automatic',
      items: [
        {
          id: 'auto-0',
          date: '2026-11-13',
          payee: 'Fixture Grocer',
          account: 'checking',
          amount: -2500,
          category: 'food',
          source: 'ai',
          model: 'fixture-model',
        },
        {
          id: 'auto-1',
          date: '2026-11-13',
          payee: 'Fixture Rail',
          account: 'checking',
          amount: -4000,
          category: 'travel',
          source: 'correction',
          model: null,
        },
      ],
    },
    {
      run: 'run-2',
      at: '2026-11-12T09:30:00.000Z',
      kind: 'saved',
      items: [
        {
          id: 'saved-0',
          date: '2026-11-12',
          payee: 'Fixture Cafe',
          account: 'checking',
          amount: -700,
          category: 'food',
          source: 'rule',
          model: null,
        },
      ],
    },
  ];
  const served = {
    'categorization-automatic': async () => batches,
    'categorization-automatic-undo': async () => ({ undone: 1 }),
    'categorization-automatic-confirm': async () => ({ confirmed: 1 }),
    'categorization-automatic-change': async () => ({
      batch: 'b-change',
      applied: ['auto-0'],
      failed: [],
      saved: [{ payee: 'Fixture Grocer', category: 'Travel' }],
    }),
  };
  const sent = (calls: Calls, name: string) =>
    calls.filter(call => call.name === name).map(call => call.args);

  async function openRegion() {
    const region = await screen.findByRole('region', {
      name: 'Categorized for you',
    });
    if (!within(region).queryByText('Fixture Grocer')) {
      await userEvent.click(
        within(region).getByRole('button', { name: 'Show' }),
      );
    }
    return region;
  }

  it('is folded to its count until asked for, and says why each was applied', async () => {
    serve({ items: [], undoable: null } as never, served);
    renderPage();
    const region = await screen.findByRole('region', {
      name: 'Categorized for you',
    });
    expect(
      within(region).getByText('3 to check from the last 30 days'),
    ).toBeVisible();
    expect(within(region).queryByText('Fixture Grocer')).toBeNull();
    await openRegion();
    expect(
      within(region).getByText('suggested by AI (fixture-model)'),
    ).toBeVisible();
    expect(within(region).getByText('from your corrections')).toBeVisible();
    expect(within(region).getByText('matches your rule')).toBeVisible();
    expect(
      within(region).getByRole('group', {
        name: 'Saved categories, as they arrived',
      }),
    ).toHaveTextContent('Fixture Cafe');
  });

  it('undoes, confirms or changes one at a time, or a whole sync', async () => {
    const calls = serve({ items: [], undoable: null } as never, served);
    const store = renderPage();
    const region = await openRegion();

    await userEvent.click(
      within(region).getByRole('button', { name: 'Undo: Fixture Rail' }),
    );
    await waitFor(() =>
      expect(sent(calls, 'categorization-automatic-undo')).toEqual([
        { ids: ['auto-1'] },
      ]),
    );
    await userEvent.click(
      await within(region).findByRole('button', {
        name: 'Looks right: Fixture Cafe',
      }),
    );
    await waitFor(() =>
      expect(sent(calls, 'categorization-automatic-confirm')).toEqual([
        { ids: ['saved-0'] },
      ]),
    );

    await userEvent.click(
      await within(region).findByRole('button', {
        name: 'Groceries for Fixture Grocer. Change category',
      }),
    );
    const modal = store.getState().modals.modalStack.at(-1);
    if (modal?.name !== 'category-autocomplete') {
      throw new Error('category menu not open');
    }
    act(() => modal.options.onSelect('travel', 'Travel'));
    await waitFor(() =>
      expect(sent(calls, 'categorization-automatic-change')).toEqual([
        { id: 'auto-0', category: 'travel' },
      ]),
    );
    expect(
      await within(region).findByText(
        'Changed. Fixture Grocer goes to Travel from now on. You can change this in Rules.',
      ),
    ).toBeVisible();

    await userEvent.click(
      within(region).getByRole('button', { name: 'Undo all 2' }),
    );
    await waitFor(() =>
      expect(sent(calls, 'categorization-automatic-undo')[1]).toEqual({
        ids: ['auto-0', 'auto-1'],
      }),
    );
  });

  it('goes through them from the keyboard', async () => {
    const calls = serve({ items: [], undoable: null } as never, served);
    const store = renderPage();
    await openRegion();
    const list = screen.getByRole('listbox', {
      name: 'Categories applied for you',
    });
    act(() => list.focus());
    // The cursor starts on the first row; j moves it to the next.
    await userEvent.keyboard('j');
    await userEvent.keyboard('a');
    await waitFor(() =>
      expect(sent(calls, 'categorization-automatic-confirm')).toEqual([
        { ids: ['auto-1'] },
      ]),
    );
    act(() => list.focus());
    await userEvent.keyboard('j');
    await userEvent.keyboard('d');
    await waitFor(() =>
      expect(sent(calls, 'categorization-automatic-undo')).toEqual([
        { ids: ['saved-0'] },
      ]),
    );
    act(() => list.focus());
    await userEvent.keyboard('k');
    await userEvent.keyboard('{Enter}');
    const modal = store.getState().modals.modalStack.at(-1);
    if (modal?.name !== 'category-autocomplete') {
      throw new Error('category menu not open');
    }
    // Closing the menu gives the keys back to this list, not the queue's.
    act(() => list.blur());
    act(() => modal.options.onClose?.());
    expect(list).toHaveFocus();
  });

  it('is open when the person came to see it', async () => {
    serve({ items: [], undoable: null } as never, served);
    renderPage({ showAutomatic: true });
    expect(await screen.findByText('Fixture Grocer')).toBeVisible();
  });

  describe('beside an account table', () => {
    // Stands in for the table: what it reads from the pair, and a row the
    // pointer is on.
    function Table() {
      const pair = useReviewPair();
      return (
        <div>
          <output aria-label="waiting">
            {[...(pair?.waiting ?? [])].sort().join(',')}
          </output>
          <output aria-label="paired">
            {pair?.pairedId ? `${pair.pairedId} ${pair.source}` : ''}
          </output>
          <button onClick={() => pair?.pair('t-air', 'table')}>
            Point at the airline row
          </button>
        </div>
      );
    }

    function renderBeside() {
      const queryClient = createTestQueryClient();
      queryClient.setQueryData(accountQueries.lists(), [
        { id: 'checking', name: 'Fixture checking' } as AccountEntity,
        { id: 'savings', name: 'Fixture savings' } as AccountEntity,
      ]);
      render(
        <TestProviders store={createTestAppStore()} queryClient={queryClient}>
          <MemoryRouter>
            <ReviewPairProvider>
              <Table />
              <ReviewLane accountIds={['checking']} scopeName="Checking" />
            </ReviewPairProvider>
          </MemoryRouter>
        </TestProviders>,
      );
    }

    it('lists only the account it is beside, and tells the table which', async () => {
      const elsewhere = item('t-else', 'Other bank', { account: 'savings' });
      serve({ items: [market, airline, elsewhere], undo: null });
      renderBeside();

      expect(await screen.findByText('Corner market')).toBeInTheDocument();
      expect(screen.queryByText('Other bank')).not.toBeInTheDocument();
      expect(screen.getByText(/· Checking/)).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByLabelText('waiting')).toHaveTextContent(
          't-air,t-market',
        ),
      );
    });

    it('marks one transaction in both places, from either side', async () => {
      serve({ items: [market, airline], undo: null });
      renderBeside();
      const card = (await screen.findByText('Fixture Air')).closest(
        '[role="option"]',
      )!;

      // The pointer on a card points at its row in the table.
      await userEvent.hover(card);
      expect(screen.getByLabelText('paired')).toHaveTextContent(
        't-air lane-hover',
      );
      await userEvent.unhover(card);
      expect(screen.getByLabelText('paired')).toHaveTextContent('');

      // The pointer on the row in the table rings the card.
      await userEvent.click(
        screen.getByRole('button', { name: 'Point at the airline row' }),
      );
      expect(card).toHaveAttribute('data-paired', 'true');
    });
  });
});
