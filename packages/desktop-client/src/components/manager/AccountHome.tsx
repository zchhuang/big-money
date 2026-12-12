import React, { useEffect, useState } from 'react';

import {
  createBudget,
  downloadBudget,
  loadAllFiles,
  loadBudget,
} from '#budgetfiles/budgetfilesSlice';
import { useDispatch, useSelector } from '#redux';

import { chooseAccountHome, takeAutoOpenPending } from './accountHomeChoice';
import { BudgetFileSelection } from './BudgetFileSelection';

/**
 * The signed-in account's home. Right after Log in or Sign up it makes the
 * first budget, or opens the only one; otherwise, and when there is a choice
 * to make, it shows the budget list.
 */
export function AccountHome() {
  const dispatch = useDispatch();
  const userData = useSelector(state => state.user.data);
  const isOffline = Boolean(userData?.offline);
  const [showList, setShowList] = useState(false);

  useEffect(() => {
    let isCancelled = false;

    async function run() {
      // Decide on a fresh list: the one in the store may still be the
      // previous account's.
      const files = await dispatch(loadAllFiles()).unwrap();
      if (isCancelled) {
        return;
      }
      // Used up by this decision, whatever it is, so a later run (coming
      // back online, Switch file) shows the list instead of reopening.
      const home = chooseAccountHome({
        files: files ?? [],
        isOffline,
        shouldAutoOpen: takeAutoOpenPending(),
      });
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
  }, [dispatch, isOffline]);

  return showList ? <BudgetFileSelection /> : null;
}
