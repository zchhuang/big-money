import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';

type AppSearchContextValue = {
  isOpen: boolean;
  text: string;
  setText: (text: string) => void;
  openSearch: (text?: string) => void;
  closeSearch: () => void;
};

// Without a provider (a component on its own in a test) search stays closed.
const AppSearchContext = createContext<AppSearchContextValue>({
  isOpen: false,
  text: '',
  setText: () => undefined,
  openSearch: () => undefined,
  closeSearch: () => undefined,
});

/** Whether app search is open, for the window itself and what opens it. */
export function AppSearchProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [text, setText] = useState('');

  const openSearch = (text = '') => {
    setText(text);
    setIsOpen(true);
  };
  const closeSearch = () => setIsOpen(false);

  return (
    <AppSearchContext.Provider
      value={{ isOpen, text, setText, openSearch, closeSearch }}
    >
      {children}
    </AppSearchContext.Provider>
  );
}

export function useAppSearch() {
  return useContext(AppSearchContext);
}
