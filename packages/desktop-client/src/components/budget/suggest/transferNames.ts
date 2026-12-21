import type { AccountEntity, PayeeEntity } from '@actual-app/core/types/models';

/** A transfer's payee is the account, and has no name of its own. */
export function getTransferNames(
  payees: readonly PayeeEntity[],
  accounts: readonly AccountEntity[],
): ReadonlyMap<PayeeEntity['id'], string | undefined> {
  const names = new Map(accounts.map(({ id, name }) => [id, name]));
  return new Map(
    payees.flatMap(({ id, transfer_acct }) =>
      transfer_acct == null ? [] : [[id, names.get(transfer_acct)] as const],
    ),
  );
}
