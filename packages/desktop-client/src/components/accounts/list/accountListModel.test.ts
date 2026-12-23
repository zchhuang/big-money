import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';
import type {
  AccountEntity,
  AccountGroupEntity,
} from '@actual-app/core/types/models';

import { accountsInView, listAccountTypes, totalOf } from './accountListModel';

function account(id: string, rest: object = {}) {
  return {
    id,
    name: id,
    offbudget: 0,
    closed: 0,
    account_group_id: null,
    ...rest,
  } as AccountEntity;
}
function wealth(
  id: string,
  type: WealthAccount['class'],
  balance: number | null,
) {
  return { id, class: type, balance } as WealthAccount;
}

const groups = [{ id: 'g', name: 'Emergency' }] as AccountGroupEntity[];
const accounts = [
  account('house', { offbudget: 1 }),
  account('savings', { account_group_id: 'g' }),
  account('checking'),
  account('mystery', { offbudget: 1 }),
  account('emptied', { closed: 1 }),
  account('left over', { closed: 1 }),
];
const known = [
  wealth('house', 'other', 900),
  wealth('savings', 'cash', 50),
  wealth('checking', 'cash', 10),
  wealth('mystery', 'investment', null),
  wealth('emptied', 'cash', 0),
  wealth('left over', 'cash', 5),
];

describe('listAccountTypes', () => {
  const { types, closed } = listAccountTypes(accounts, groups, known);

  it("lists the types in the balance sheet's order, groups last", () => {
    expect(types.map(entry => entry.class)).toEqual([
      'cash',
      'investment',
      'other',
    ]);
    expect(
      types[0].buckets.map(({ group, accounts }) => [
        group?.name,
        accounts.map(entry => entry.id),
      ]),
    ).toEqual([
      [undefined, ['checking', 'left over']],
      ['Emergency', ['savings']],
    ]);
  });

  it('lists the types as they were dragged, a new one last', () => {
    const dragged = listAccountTypes(accounts, groups, known, [
      'other',
      'loan',
      'cash',
    ]);
    expect(dragged.types.map(entry => entry.class)).toEqual([
      'other',
      'cash',
      'investment',
    ]);
  });

  it('adds up what is known, and never calls an unknown balance zero', () => {
    expect(types[0].total).toEqual({ value: 65, unknown: 0 });
    expect(types[1].total).toEqual({ value: null, unknown: 1 });
  });

  it('folds away only the closed accounts that hold nothing', () => {
    expect(closed.map(entry => entry.id)).toEqual(['emptied']);
  });
});

describe('accountsInView', () => {
  const total = (view?: string) =>
    totalOf(accountsInView(view, accounts, known));

  it('covers the accounts whose rows the view shows', () => {
    expect(total()).toEqual({ value: 965, unknown: 1 });
    expect(total('cash')).toEqual({ value: 65, unknown: 0 });
    // Closed accounts are on neither side.
    expect(total('onbudget')).toEqual({ value: 60, unknown: 0 });
    expect(total('offbudget')).toEqual({ value: 900, unknown: 1 });
    expect(total('checking')).toEqual({ value: 10, unknown: 0 });
    expect(total('mystery')).toEqual({ value: null, unknown: 1 });
  });
});
