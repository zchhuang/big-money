import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import { act, renderHook } from '@testing-library/react';
import { vi } from 'vitest';

import { createTestAppStore, TestProviders } from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';

import { useCategorizeArrivals } from './useCategorizeArrivals';

const setHandlers = installFakeBackend();

async function arrive(ids: string[], answer: () => { count: number }) {
  const handler = vi.fn(answer);
  setHandlers({ 'categorization-arrivals': handler });
  const store = createTestAppStore();
  const { result } = renderHook(() => useCategorizeArrivals(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemoryRouter>
        <TestProviders store={store}>{children}</TestProviders>
      </MemoryRouter>
    ),
  });
  await act(() => result.current(ids));
  return { handler, notes: store.getState().notifications.notifications };
}

describe('useCategorizeArrivals', () => {
  it('says what it categorized, with a way to see it', async () => {
    const { handler, notes } = await arrive(['a', 'b'], () => ({ count: 2 }));
    expect(handler).toHaveBeenCalledWith({ ids: ['a', 'b'] });
    expect(notes[0].message).toBe('Categorized 2 new transactions.');
    expect(notes[0].button?.title).toBe('See them');
  });

  it('says nothing when nothing arrived, or was categorized', async () => {
    const none = await arrive([], () => ({ count: 1 }));
    expect(none.handler).not.toHaveBeenCalled();
    expect(none.notes).toEqual([]);
    expect((await arrive(['a'], () => ({ count: 0 }))).notes).toEqual([]);
  });
});
