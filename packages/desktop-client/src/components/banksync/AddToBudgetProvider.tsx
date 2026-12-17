import { createContext, use, useState } from 'react';
import type { ReactNode } from 'react';

import { useAddToBudget } from './useAddToBudget';
import { useAutomaticAdd } from './useAutomaticAdd';

type AddToBudget = Pick<ReturnType<typeof useAddToBudget>, 'runs' | 'add'> & {
  /** The app is adding accounts unasked: the button waits. */
  isAddingByItself: boolean;
};

const AddToBudgetContext = createContext<AddToBudget | null>(null);

/**
 * Adding bank accounts to the budget, by itself or by the button on
 * Connections. App-wide, so accounts are added on any page and Connections
 * says what came of it.
 */
export function AddToBudgetProvider({ children }: { children: ReactNode }) {
  const { runs, add, takeBack } = useAddToBudget();
  const [isAddingByItself, setIsAddingByItself] = useState(false);
  useAutomaticAdd({ add, takeBack, onWorking: setIsAddingByItself });
  return (
    <AddToBudgetContext value={{ runs, add, isAddingByItself }}>
      {children}
    </AddToBudgetContext>
  );
}

export function useAddToBudgetRuns(): AddToBudget {
  const value = use(AddToBudgetContext);
  if (!value) throw new Error('AddToBudgetProvider is missing');
  return value;
}
