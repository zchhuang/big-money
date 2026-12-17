import { useRef, useState } from 'react';

import { q } from '@actual-app/core/shared/query';
import type { FinancialAccountEntity } from '@actual-app/core/types/models';

import { useSyncAndDownloadMutation } from '#accounts';
import type { SyncAndDownloadResult } from '#accounts';
import { aqlQuery } from '#queries/aqlQuery';
import { useStore } from '#redux';

import { defaultStartDate } from './defaultStartDate';

/** A bank account that now has a budget account of its own. */
export type AddedAccount = {
  name: string;
  actualAccountId: string;
  /** Investments and loans may have no transactions, only a value. */
  isTracked: boolean;
  /** How many transactions it holds; null while that is not known. */
  transactions: number | null;
};

export type AddRun = {
  /**
   * `adding` the accounts, `importing` their transactions, `settling` while
   * later transactions are still looked for, then `done`.
   */
  phase: 'adding' | 'importing' | 'settling' | 'done';
  added: AddedAccount[];
  failed: Array<{ id: string; name: string; error: string }>;
  /** Why the transactions are not in yet, when the import did not run. */
  importProblem: 'busy' | 'failed' | null;
};

// Another bank sync may be running: wait for it, then bring these in.
export const BUSY_RETRY_MS = 2_000;
export const BUSY_LIMIT_MS = 2 * 60_000;
// A bank just connected may answer with nothing, or only its latest
// transactions, and have the rest seconds later: look again after each wait.
export const LATER_ROWS_MS = [15_000, 30_000, 75_000];

function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function countTransactions(
  added: AddedAccount[],
): Promise<AddedAccount[]> {
  try {
    const { data } = (await aqlQuery(
      q('transactions')
        .filter({
          account: { $oneof: added.map(account => account.actualAccountId) },
          starting_balance_flag: false,
        })
        .groupBy('account')
        .select(['account', { count: { $count: '$id' } }]),
    )) as { data: Array<{ account: string; count: number }> };
    return added.map(account => ({
      ...account,
      transactions:
        data.find(row => row.account === account.actualAccountId)?.count ?? 0,
    }));
  } catch {
    // The accounts are there either way; only the figure is missing.
    return added;
  }
}

/**
 * "Add to budget": makes a budget account for each bank account given, one
 * at a time so that one refused does not stop the rest, then brings their
 * transactions in at once. Runs are kept by connection. Looking again for
 * late transactions goes on when the page is left, and ends with the budget.
 */
export function useAddToBudget(
  addNew: (
    account: FinancialAccountEntity,
    importStartDate: string,
  ) => Promise<{ actualAccountId: string } | { error: string }>,
) {
  const { mutateAsync: syncAndDownload } = useSyncAndDownloadMutation();
  const store = useStore();
  const [runs, setRuns] = useState<Readonly<Record<string, AddRun>>>({});
  const latest = useRef(new Map<string, symbol>());

  async function importOnce(
    notify: 'problems' | 'none',
  ): Promise<SyncAndDownloadResult['status']> {
    try {
      return (await syncAndDownload({ notify })).status;
    } catch {
      return 'failed';
    }
  }

  async function add(
    connectionId: string,
    accounts: readonly FinancialAccountEntity[],
  ) {
    const token = Symbol(connectionId);
    latest.current.set(connectionId, token);
    const budgetId = store.getState().prefs.local?.id;
    const isSameBudget = () => store.getState().prefs.local?.id === budgetId;
    let run: AddRun = {
      phase: 'adding',
      added: [],
      failed: [],
      importProblem: null,
    };
    function update(changes: Partial<AddRun>) {
      run = { ...run, ...changes };
      if (latest.current.get(connectionId) !== token) return;
      const next = run;
      setRuns(previous => ({ ...previous, [connectionId]: next }));
    }

    update({});
    const importStartDate = defaultStartDate();
    for (const account of accounts) {
      if (!isSameBudget()) return;
      const { id, name, type } = account;
      const result = await addNew(account, importStartDate);
      if ('error' in result) {
        update({ failed: [...run.failed, { id, name, error: result.error }] });
        continue;
      }
      update({
        added: [
          ...run.added,
          {
            name,
            actualAccountId: result.actualAccountId,
            isTracked: type === 'investment' || type === 'loan',
            transactions: null,
          },
        ],
      });
    }
    if (run.added.length === 0) {
      update({ phase: 'done' });
      return;
    }

    update({ phase: 'importing' });
    const busyUntil = Date.now() + BUSY_LIMIT_MS;
    let status = await importOnce('problems');
    while (status === 'busy' && Date.now() < busyUntil) {
      await delay(BUSY_RETRY_MS);
      if (!isSameBudget()) return;
      status = await importOnce('problems');
    }

    for (const wait of [...LATER_ROWS_MS, null]) {
      if (!isSameBudget()) return;
      const isLast = wait === null || run.added.every(a => a.isTracked);
      update({
        phase: isLast && status === 'synced' ? 'done' : 'settling',
        importProblem:
          status === 'synced' ? null : status === 'busy' ? 'busy' : 'failed',
        added: await countTransactions(run.added),
      });
      if (wait === null || run.phase === 'done') break;
      await delay(wait);
      // A newer press on this connection looks for them itself.
      if (!isSameBudget() || latest.current.get(connectionId) !== token) return;
      const again = await importOnce('none');
      // A later look that fails takes nothing back from one that worked.
      if (again === 'synced' || status !== 'synced') status = again;
    }
    update({ phase: 'done' });
  }

  return { runs, add };
}
