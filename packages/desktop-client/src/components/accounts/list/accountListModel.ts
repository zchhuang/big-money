import {
  addUp,
  isWealthClass,
  WEALTH_CLASSES,
} from '@actual-app/core/shared/wealth/wealthModel';
import type {
  Total,
  WealthAccount,
  WealthClass,
} from '@actual-app/core/shared/wealth/wealthModel';
import type {
  AccountEntity,
  AccountGroupEntity,
} from '@actual-app/core/types/models';

import { applyOrder } from '#components/reorder/savedOrder';
import { buildAccountSide } from '#components/sidebar/redesign/useSidebarAccountTree';
import type { GroupBucket } from '#components/sidebar/redesign/useSidebarAccountTree';

export type AccountType = {
  class: WealthClass;
  total: Total;
  /** Accounts outside any group first, then each group. */
  buckets: GroupBucket[];
};

/**
 * The accounts of one view: a type, one side of the budget, one account, or
 * all of them. As the rows of that view, a side leaves out closed accounts
 * and a type does not.
 */
export function accountsInView(
  view: string | undefined,
  accounts: readonly AccountEntity[],
  wealth: readonly WealthAccount[],
): WealthAccount[] {
  if (view === undefined) return [...wealth];
  if (isWealthClass(view)) {
    return wealth.filter(account => account.class === view);
  }
  if (view === 'onbudget' || view === 'offbudget') {
    const side = view === 'offbudget' ? 1 : 0;
    const ids = new Set(
      accounts
        .filter(account => !account.closed && account.offbudget === side)
        .map(account => account.id),
    );
    return wealth.filter(account => ids.has(account.id));
  }
  return wealth.filter(account => account.id === view);
}

export function totalOf(accounts: readonly WealthAccount[]): Total {
  return addUp(accounts.map(account => account.balance));
}

/**
 * Each type that holds an account, in the order they were dragged into, or
 * else the balance sheet's. A total
 * covers the same accounts as on Wealth; a closed account is listed only
 * while it still holds something.
 */
export function listAccountTypes(
  accounts: readonly AccountEntity[],
  groups: AccountGroupEntity[],
  wealth: readonly WealthAccount[],
  typeOrder: readonly string[] = [],
): { types: AccountType[]; closed: AccountEntity[] } {
  const known = new Map(wealth.map(account => [account.id, account]));
  const isListed = (account: AccountEntity) =>
    !account.closed || (known.get(account.id)?.balance ?? 0) !== 0;

  const types = WEALTH_CLASSES.flatMap(entry => {
    const listed = accounts
      .filter(
        account => isListed(account) && known.get(account.id)?.class === entry,
      )
      // The two sides of the budget are ordered apart.
      .sort((a, b) => a.offbudget - b.offbudget);
    if (listed.length === 0) return [];
    return [
      {
        class: entry,
        total: totalOf(wealth.filter(account => account.class === entry)),
        buckets: buildAccountSide(listed, groups).buckets,
      },
    ];
  });
  return {
    types: applyOrder(types, entry => entry.class, typeOrder),
    closed: accounts.filter(account => !isListed(account)),
  };
}
