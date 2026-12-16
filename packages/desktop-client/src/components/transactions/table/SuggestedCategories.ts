import { createContext, useContext } from 'react';

/** The name of the category Review suggests, by transaction ID. */
export const SuggestedCategoriesContext = createContext<
  Readonly<Record<string, string>>
>({});

export function useSuggestedCategory(id: string): string | undefined {
  return useContext(SuggestedCategoriesContext)[id];
}
