import { send } from '@actual-app/core/platform/client/connection';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { alertQueries } from './queries';

/** Open alerts the person has neither read nor dismissed; 0 when unknown. */
export function useUnreadAlertCount() {
  const { data } = useQuery(alertQueries.inbox());
  return data?.kind === 'ready' ? data.inbox.unread : 0;
}

/**
 * Marks alerts read or dismissed for this person, then reads the inbox
 * again. Resolves with the server's reason when it refused.
 */
export function useAlertAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      action,
      ids,
    }: {
      action: 'read' | 'dismiss';
      ids: string[];
    }) => {
      const result = await send(
        action === 'read' ? 'alerts-mark-read' : 'alerts-dismiss',
        { ids },
      );
      return 'error' in result ? { error: result.error } : { error: null };
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: alertQueries.all() }),
  });
}
