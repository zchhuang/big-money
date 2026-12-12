import React, { useEffect, useState } from 'react';

import {
  createBudget,
  downloadBudget,
  loadAllFiles,
  loadBudget,
} from '#budgetfiles/budgetfilesSlice';
import { useDispatch, useSelector } from '#redux';

import {
  chooseAccountHome,
  hasAutoOpenedFor,
  markAutoOpenedFor,
} from './accountHomeChoice';
import { BudgetFileSelection } from './BudgetFileSelection';

/**
 * The signed-in account's home: makes its first budget, or opens its only
 * one, and shows the budget list only when there is a choice to make.
 */
export function AccountHome() {
  const dispatch = useDispatch();
  const userData = useSelector(state => state.user.data);
  // An account without an id still gets the guard, so it can close a budget.
  const userId =
    (userData && 'userId' in userData ? userData.userId : null) ?? '';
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
      const home = chooseAccountHome({
        files: files ?? [],
        isOffline,
        hasAutoOpened: hasAutoOpenedFor(userId),
      });
      if (home.kind === 'list') {
        setShowList(true);
        return;
      }
      markAutoOpenedFor(userId);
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
    void run();

    return () => {
      isCancelled = true;
    };
  }, [dispatch, isOffline, userId]);

  return showList ? <BudgetFileSelection /> : null;
}
