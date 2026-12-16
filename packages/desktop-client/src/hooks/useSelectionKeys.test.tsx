import type { ReactNode } from 'react';

import { act, fireEvent, render, renderHook } from '@testing-library/react';

import { createTestAppStore, TestProviders } from '#mocks';
import { pushModal } from '#modals/modalsSlice';

import { useSelected } from './useSelected';
import { useSelectionKeys } from './useSelectionKeys';

vi.mock(
  '@actual-app/core/platform/client/connection',
  () => import('#mocks/connection'),
);

const rows = [{ id: 'one' }, { id: 'two' }, { id: 'three' }];

function renderList(modal?: string) {
  const store = createTestAppStore();
  const { result } = renderHook(
    () => {
      const selection = useSelected('test', rows, []);
      useSelectionKeys({ selection, modal });
      return selection;
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <TestProviders store={store}>{children}</TestProviders>
      ),
    },
  );
  return {
    selected: () => [...result.current.items],
    select: (id: string, isRangeSelect = false) =>
      act(() => result.current.dispatch({ type: 'select', id, isRangeSelect })),
    openModal: () =>
      act(() => {
        store.dispatch(
          pushModal({ modal: { name: 'manage-rules', options: {} } }),
        );
      }),
  };
}

function press(
  key: string,
  init: object = {},
  target: Element = document.body,
) {
  const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
  fireEvent.keyDown(target, { key, code, ...init });
  fireEvent.keyUp(target, { key, code, ...init });
}

describe('useSelectionKeys', () => {
  it('selects every row, also when some are selected already', () => {
    const list = renderList();
    list.select('two');
    press('a', { metaKey: true });
    expect(list.selected()).toEqual(['one', 'two', 'three']);
  });

  it('clears the selection and where a range starts', () => {
    const list = renderList();
    list.select('one');
    press('Escape');
    expect(list.selected()).toEqual([]);

    list.select('three', true);
    expect(list.selected()).toEqual(['three']);
  });

  it('leaves the keys alone while typing', () => {
    const list = renderList();
    const { container } = render(<input />);
    list.select('two');
    const input = container.querySelector('input')!;
    press('a', { metaKey: true }, input);
    press('Escape', {}, input);
    expect(list.selected()).toEqual(['two']);
  });

  it('leaves the keys to a dialog in front of the list', () => {
    const list = renderList();
    list.select('two');
    list.openModal();
    press('a', { metaKey: true });
    press('Escape');
    expect(list.selected()).toEqual(['two']);
  });

  it('selects all in a dialog, where Escape stays the way out', () => {
    const list = renderList('manage-rules');
    list.openModal();
    press('a', { metaKey: true });
    press('Escape');
    expect(list.selected()).toEqual(['one', 'two', 'three']);
  });
});
