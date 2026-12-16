import { useState } from 'react';

import { useStore } from '#redux';

import { useMetadataPref } from './useMetadataPref';

const keptByStore = new WeakMap<object, Map<string, unknown>>();

/**
 * `useState` that still has its value when the page is opened again, until
 * the app reloads. Each budget keeps its own. A `null` name keeps nothing,
 * for a component that is a page in one place and a dialog in another.
 */
export function useSessionState<T>(
  name: string | null,
  initial: T,
): [T, (value: T) => void] {
  const store = useStore();
  const [budgetId] = useMetadataPref('id');
  const key = `${budgetId}/${name}`;
  const [value, setValue] = useState(() => {
    const kept = keptByStore.get(store);
    return name !== null && kept?.has(key) ? (kept.get(key) as T) : initial;
  });

  function update(next: T) {
    setValue(next);
    if (name === null) return;
    const kept = keptByStore.get(store) ?? new Map<string, unknown>();
    keptByStore.set(store, kept.set(key, next));
  }
  return [value, update];
}
