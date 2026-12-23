import { useState } from 'react';

import { send } from '@actual-app/core/platform/client/connection';
import type { SpendingKind } from '@actual-app/core/shared/suggested-budget/models';
import { useMutation } from '@tanstack/react-query';

import { useOutsideMonthPrefs } from '#components/budget/one-offs/useOutsideMonth';

/**
 * Remembers which purchases the person counts in a usual month (L064). What
 * one was sorted as before is put back when it is left out again.
 */
export function useCountPayment() {
  const { sorted } = useOutsideMonthPrefs();
  const [before, setBefore] = useState<
    Readonly<Record<string, SpendingKind | undefined>>
  >({});
  const { mutate, isError, variables } = useMutation({
    mutationFn: (change: {
      transactionId: string;
      kind: SpendingKind | null;
    }) => send('budget/remember-spending', change),
    // The budget is on this device.
    networkMode: 'always',
  });
  return {
    /** Tries again what could not be saved; null when all was. */
    retry: isError && variables ? () => mutate(variables) : null,
    count: (transactionId: string, isCounted: boolean) => {
      const kind = sorted[transactionId];
      if (isCounted && kind !== 'usual') {
        setBefore(known => ({ ...known, [transactionId]: kind }));
      }
      mutate({
        transactionId,
        kind: isCounted ? 'usual' : (before[transactionId] ?? null),
      });
    },
  };
}
