import { useHotkeys } from 'react-hotkeys-hook';

import { useModalState } from './useModalState';
import type { Actions } from './useSelected';

type SelectionKeysOptions = {
  selection: {
    items: ReadonlySet<string>;
    /** Of `useSelected` itself: the provider's select-all is a toggle. */
    dispatch: (action: Actions) => void;
  };
  /** The dialog that holds the list; leave it out for a list on a page. */
  modal?: string;
};

/**
 * The keys every list with checkboxes shares: Cmd/Ctrl+A selects all the rows
 * shown, and Escape clears the selection. In a dialog Escape closes the dialog
 * instead. Neither acts while typing, or while another dialog is in front.
 */
export function useSelectionKeys({ selection, modal }: SelectionKeysOptions) {
  const { activeModal } = useModalState();
  const isInFront = activeModal === modal;
  const { items, dispatch } = selection;

  useHotkeys(
    'ctrl+a, cmd+a, meta+a',
    () => dispatch({ type: 'select-all' }),
    { enabled: isInFront, preventDefault: true },
    [dispatch],
  );
  useHotkeys(
    'escape',
    () => dispatch({ type: 'select-none' }),
    { enabled: isInFront && modal === undefined && items.size > 0 },
    [dispatch],
  );
}
