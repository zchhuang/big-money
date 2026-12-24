import { useState } from 'react';

import { send } from '@actual-app/core/platform/client/connection';
import type { TradeOrderDraft } from '@actual-app/core/types/models';
import { useQueryClient } from '@tanstack/react-query';

import { tradeOrderQueries } from './queries';

type Result<T> = { data: T } | { error: string };

/**
 * Changes to the user's trade log. Each reads the log again after, so the
 * page shows what the server kept; a refusal's reason is kept to show.
 */
export function useTradeOrderChanges() {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  async function run<T>(work: Promise<Result<T>>): Promise<T | null> {
    const result = await work;
    await queryClient.invalidateQueries({ queryKey: tradeOrderQueries.all() });
    if ('error' in result) {
      setError(result.error);
      return null;
    }
    setError(null);
    return result.data;
  }

  return {
    error,
    clearError: () => setError(null),
    /** The order's id once kept, or null when refused. */
    save: async (id: string | null, order: TradeOrderDraft) =>
      (await run(send('trade-order-save', id ? { id, order } : { order })))
        ?.id ?? null,
    remove: (id: string) => run(send('trade-order-remove', { id })),
  };
}
