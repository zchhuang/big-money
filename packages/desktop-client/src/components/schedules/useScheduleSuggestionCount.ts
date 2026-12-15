import { useQuery } from '@tanstack/react-query';

import { scheduleSuggestionQueries } from './queries';

/** Suggestions waiting for a decision; 0 until known. */
export function useScheduleSuggestionCount() {
  const { data } = useQuery(scheduleSuggestionQueries.pending());
  return data?.length ?? 0;
}
