import { useEffect, useEffectEvent, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { send } from '@actual-app/core/platform/client/connection';
import type {
  AccountEntity,
  FinancialAccountListEntity,
} from '@actual-app/core/types/models';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { accountQueries } from '#accounts';
import { sync } from '#app/appSlice';
import { financialQueries } from '#financial/queries';
import { useNavigate } from '#hooks/useNavigate';
import { useSyncServerStatus } from '#hooks/useSyncServerStatus';
import { addNotification } from '#notifications/notificationsSlice';
import { useDispatch, useStore } from '#redux';

import { possibleMatches, undecidedAccounts } from './accountsToAdd';
import { describeError } from './connectionStatus';
import { DEFAULT_START_DAYS } from './defaultStartDate';
import type { AddedAccount, useAddToBudget } from './useAddToBudget';

type AutomaticAddOptions = Pick<
  ReturnType<typeof useAddToBudget>,
  'add' | 'takeBack'
> & {
  onWorking: (isWorking: boolean) => void;
};

// An account that could not be added is tried again this much later.
const RETRY_MS = 5 * 60_000;

/**
 * Whether one of the budget's own accounts may already be this one. A card
 * or a loan is money owed, so an account holding money (cash, a house) is
 * not it.
 */
async function mayBeHere(
  account: FinancialAccountListEntity,
  allAccounts: readonly FinancialAccountListEntity[],
  budgetAccounts: readonly AccountEntity[],
) {
  const matches = possibleMatches([account], allAccounts, budgetAccounts);
  const isOwed = account.type === 'credit_card' || account.type === 'loan';
  if (!isOwed || account.maybeSameAs?.length) return matches.length > 0;
  for (const { id } of matches) {
    const balance = await send('account-balance', { id, cutoff: new Date() });
    if (balance <= 0) return true;
  }
  return false;
}

/**
 * Adds connected bank accounts nobody decided about to the budget, without
 * being asked, and says so with a way to take it back (L055). Looks whenever
 * the list of bank accounts is read: on opening the budget, on a bank sync,
 * and when a connection brings accounts. The budget is synced first, so what
 * another device did counts, and the server has the last word.
 */
export function useAutomaticAdd({
  add,
  takeBack,
  onWorking,
}: AutomaticAddOptions) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const store = useStore();
  const queryClient = useQueryClient();
  const isOnline = useSyncServerStatus() === 'online';
  const { data: accounts = [], dataUpdatedAt } = useQuery(
    financialQueries.accounts(),
  );
  const triedAt = useRef(new Map<string, number>());
  const isRunning = useRef(false);

  function say(connectionId: string, added: AddedAccount[]) {
    const names = added.map(account => account.name).join(', ');
    dispatch(
      addNotification({
        notification: {
          id: `added-to-budget-${added[0].id}-${added[0].actualAccountId}`,
          type: 'message',
          sticky: true,
          message: t(
            'Added to this budget, with the last {{days}} days: {{names}}. Not right? Take it back, or [choose where it goes](#connections).',
            { names, days: DEFAULT_START_DAYS },
          ),
          messageActions: {
            connections: () => void navigate('/connections'),
          },
          button: {
            title: t('Take it back'),
            action: async () => {
              const error = await takeBack(connectionId, added);
              if (error === null) return;
              dispatch(
                addNotification({
                  notification: {
                    type: 'error',
                    message: t(
                      '{{names}} could not be taken back. {{reason}}',
                      {
                        names,
                        reason: describeError(t, error),
                      },
                    ),
                  },
                }),
              );
            },
          },
        },
      }),
    );
  }

  async function addUndecided() {
    const budgetId = store.getState().prefs.local?.id;
    const isSameBudget = () => store.getState().prefs.local?.id === budgetId;
    const synced = await dispatch(sync()).unwrap();
    if ('error' in synced && synced.error) return;
    const [bankAccounts, budgetAccounts] = await Promise.all([
      queryClient.fetchQuery({ ...financialQueries.accounts(), staleTime: 0 }),
      queryClient.fetchQuery({ ...accountQueries.list(), staleTime: 0 }),
    ]);
    for (const [connectionId, waiting] of undecidedAccounts(bankAccounts)) {
      const certain: FinancialAccountListEntity[] = [];
      for (const account of waiting) {
        if (!isDue(account)) continue;
        triedAt.current.set(account.id, Date.now());
        if (!(await mayBeHere(account, bankAccounts, budgetAccounts))) {
          certain.push(account);
        }
      }
      if (certain.length === 0) continue;
      if (!isSameBudget()) return;
      const added = await add(connectionId, certain, { isAutomatic: true });
      if (added.length > 0 && isSameBudget()) say(connectionId, added);
    }
  }

  function isDue(account: FinancialAccountListEntity) {
    const last = triedAt.current.get(account.id);
    return last === undefined || Date.now() - last >= RETRY_MS;
  }

  const look = useEffectEvent(async () => {
    if (isRunning.current || !isOnline) return;
    const waiting = [...undecidedAccounts(accounts).values()].flat();
    if (!waiting.some(isDue)) return;
    isRunning.current = true;
    onWorking(true);
    try {
      await addUndecided();
    } catch (error) {
      console.error('Accounts could not be added by themselves:', error);
    } finally {
      isRunning.current = false;
      onWorking(false);
    }
  });

  useEffect(() => {
    void look();
  }, [dataUpdatedAt, isOnline]);
}
