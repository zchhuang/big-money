import { MemoryRouter } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestAppStore, TestProviders } from '#mocks';
import type { AppStore } from '#redux/store';

import { useCategorizeTransactions } from './useCategorizeTransactions';

vi.mock('@actual-app/core/platform/client/connection', async () => ({
  ...(await vi.importActual('@actual-app/core/platform/client/connection')),
  send: vi.fn(),
  listen: vi.fn(() => () => undefined),
}));

let store: AppStore;
const calls: { name: string; args: unknown }[] = [];
let queue: {
  id: string;
  parentId: string | null;
  importedId?: string;
  state?: string;
}[];
let passes: { changed: number; hasMore: boolean; stopped: unknown }[];
let applied: { count: number; left: number };

beforeEach(() => {
  store = createTestAppStore();
  calls.length = 0;
  queue = [
    { id: 'a', parentId: null },
    { id: 'part', parentId: 'split' },
    { id: 'other', parentId: null },
  ];
  passes = [{ changed: 0, hasMore: false, stopped: null }];
  applied = { count: 2, left: 0 };
  vi.mocked(send).mockImplementation((async (name: string, args: unknown) => {
    calls.push({ name, args });
    if (name === 'categorization-queue') return { items: queue, undo: null };
    if (name === 'categorization-ask-ai') return passes.shift();
    if (name === 'categorization-apply-suggestions') return applied;
    return null;
  }) as typeof send);
});

function render() {
  return renderHook(() => useCategorizeTransactions(), {
    wrapper: ({ children }) => (
      <MemoryRouter>
        <TestProviders store={store}>{children}</TestProviders>
      </MemoryRouter>
    ),
  });
}
const notes = () => store.getState().notifications.notifications;
const named = (name: string) => calls.filter(c => c.name === name);

describe('useCategorizeTransactions', () => {
  it('asks about the uncategorized ones only, then applies, with Undo', async () => {
    passes.unshift({ changed: 1, hasMore: true, stopped: null });
    const onSuccess = vi.fn();
    const { result } = render();
    await act(() =>
      result.current.categorize({ ids: ['a', 'split', 'has-one'], onSuccess }),
    );
    const ids = ['a', 'part'];
    expect(named('categorization-ask-ai').map(c => c.args)).toEqual([
      { only: ids },
      { only: ids },
    ]);
    expect(named('categorization-apply-suggestions')).toEqual([
      { name: 'categorization-apply-suggestions', args: { ids } },
    ]);
    expect(onSuccess).toHaveBeenCalledOnce();
    expect(notes()).toMatchObject([
      { message: 'Categorized 2 transactions.', isUndo: true },
    ]);
  });

  it('says there is nothing to do without asking the AI', async () => {
    const { result } = render();
    await act(() =>
      result.current.categorize({ ids: ['has-one'], onSuccess: vi.fn() }),
    );
    expect(named('categorization-ask-ai')).toEqual([]);
    expect(notes()[0].message).toMatch(/^Nothing to categorize/);
  });

  it('says why each one it could not categorize was left', async () => {
    const importedId = 'big-money:x';
    queue = [
      { id: 'a', parentId: null, importedId, state: 'abstained' },
      { id: 'b', parentId: null, importedId, state: 'pending' },
      { id: 'other', parentId: null, importedId, state: 'retry' },
    ];
    applied = { count: 0, left: 2 };
    const { result } = render();
    await act(() =>
      result.current.categorize({ ids: ['a', 'b'], onSuccess: vi.fn() }),
    );
    expect(notes()[0].message).toBe(
      '2 still need a category. AI was not sure about 1. AI was not asked about 1, because of Settings or what the bank sent.',
    );
  });

  it('points to Settings when AI is off', async () => {
    passes = [
      { changed: 0, hasMore: false, stopped: { reason: 'off', problem: null } },
    ];
    applied = { count: 0, left: 1 };
    const onSuccess = vi.fn();
    const { result } = render();
    await act(() => result.current.categorize({ ids: ['a'], onSuccess }));
    expect(onSuccess).not.toHaveBeenCalled();
    expect(notes()).toMatchObject([
      {
        message:
          '1 still needs a category. AI suggestions are off, so only your corrections were used.',
        button: { title: 'Open Settings' },
      },
    ]);
  });

  it('changes nothing when the page was left before the answer', async () => {
    let answer: (() => void) | undefined;
    const usual = vi.mocked(send).getMockImplementation()!;
    vi.mocked(send).mockImplementation((async (name: string, args: unknown) => {
      if (name === 'categorization-ask-ai') {
        await new Promise<void>(resolve => {
          answer = resolve;
        });
      }
      return usual(name as Parameters<typeof send>[0], args as never);
    }) as typeof send);
    const { result, unmount } = render();
    const done = result.current.categorize({ ids: ['a'], onSuccess: vi.fn() });
    await waitFor(() => expect(answer).toBeDefined());
    unmount();
    answer?.();
    await done;
    expect(named('categorization-apply-suggestions')).toEqual([]);
  });
});
