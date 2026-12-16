import { useSearchParams } from 'react-router';

import { send } from '@actual-app/core/platform/client/connection';
import type { AccountEntity } from '@actual-app/core/types/models';

import { useReopenAccountMutation, useUpdateAccountMutation } from '#accounts';
import {
  collapseModals,
  openAccountCloseModal,
  pushModal,
} from '#modals/modalsSlice';
import { useDispatch } from '#redux';

import { ALL_ACCOUNTS_ID } from './allAccountsId';

/** What can be done to an account, or to a view of several. */
export function useOpenAccountMenu(
  account: AccountEntity | undefined,
  view: string | undefined,
  name: string,
) {
  const dispatch = useDispatch();
  const { mutate: updateAccount } = useUpdateAccountMutation();
  const { mutate: reopenAccount } = useReopenAccountMutation();
  const [, setSearchParams] = useSearchParams();

  return () => {
    if (!account) {
      dispatch(
        pushModal({
          modal: {
            name: 'all-accounts-menu',
            options: { view: view ?? ALL_ACCOUNTS_ID, title: name },
          },
        }),
      );
      return;
    }

    const onReconcile = () =>
      dispatch(
        pushModal({
          modal: {
            name: 'account-reconcile',
            options: {
              accountId: account.id,
              onReconcile: (amount: number) => {
                setSearchParams(
                  prev => {
                    prev.set('reconcile', String(amount));
                    return prev;
                  },
                  { replace: true },
                );
                dispatch(collapseModals({ rootModalName: 'account-menu' }));
              },
            },
          },
        }),
      );
    const onEditNotes = (id: string) =>
      dispatch(
        pushModal({
          modal: {
            name: 'notes',
            options: {
              id: `account-${id}`,
              name: account.name,
              onSave: async (id, notes) => {
                await send('notes-save', { id, note: notes });
              },
            },
          },
        }),
      );

    dispatch(
      pushModal({
        modal: {
          name: 'account-menu',
          options: {
            accountId: account.id,
            onSave: account => updateAccount({ account }),
            onEditNotes,
            onCloseAccount: () =>
              void dispatch(openAccountCloseModal({ accountId: account.id })),
            onReopenAccount: () => reopenAccount({ id: account.id }),
            onReconcile,
          },
        },
      }),
    );
  };
}
