import React, { useEffect, useState } from 'react';

import {
  createBudget,
  downloadBudget,
  loadAllFiles,
  loadBudget,
} from '#budgetfiles/budgetfilesSlice';
import { useDispatch, useSelector, useStore } from '#redux';

import { decideAccountHome } from './accountHomeChoice';
import { BudgetFileSelection } from './BudgetFileSelection';

/**
 * The signed-in account's home. Right after Log in or Sign up it makes the
 * first budget, or opens the only one; otherwise, and when there is a choice
 * to make, it shows the budget list.
 */
export function AccountHome() {
  const dispatch = useDispatch();
  const store = useStore();
  const userData = useSelector(state => state.user.data);
  const isOffline = Boolean(userData?.offline);
  const [showList, setShowList] = useState(false);

  useEffect(() => {
    let isCancelled = false;

    async function run() {
      // The sign-in flag is used up by this decision, whatever it is, so a
      // later run (coming back online, Switch file) shows the list.
      const home = await decideAccountHome({
        // A fresh list: the one in the store may still be the previous
        // account's. A null server list means it failed to load.
        loadFiles: async () => {
          const files = await dispatch(loadAllFiles()).unwrap();
          return {
            files: files ?? [],
            hasRemoteList: store.getState().budgetfiles.remoteFiles !== null,
          };
        },
        isOffline,
        isCancelled: () => isCancelled,
      });
      if (home === null) {
        return;
      }
      if (home.kind === 'list') {
        setShowList(true);
        return;
      }
      if (home.kind === 'create') {
        await dispatch(createBudget({ budgetName: home.budgetName }));
      } else if (home.kind === 'open') {
        await dispatch(loadBudget({ id: home.id }));
      } else {
        await dispatch(downloadBudget({ cloudFileId: home.cloudFileId }));
      }
      // Still here: the budget did not open (its error is shown), so offer
      // the list instead of a blank screen.
      if (!isCancelled) {
        setShowList(true);
      }
    }
    run().catch(() => {
      // The files could not be listed: the list shows its own state.
      if (!isCancelled) {
        setShowList(true);
      }
    });

    return () => {
      isCancelled = true;
    };
  }, [dispatch, isOffline, store]);

  return showList ? <BudgetFileSelection /> : null;
}
