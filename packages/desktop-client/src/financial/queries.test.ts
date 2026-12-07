import type { AccountEntity } from '@actual-app/core/types/models';

import { mappedAccountsInScope } from './queries';

function account(
  id: string,
  overrides: Partial<Pick<AccountEntity, 'closed' | 'offbudget'>> = {},
): Pick<AccountEntity, 'id' | 'closed' | 'tombstone' | 'offbudget'> {
  return { id, closed: 0, tombstone: 0, offbudget: 0, ...overrides };
}

describe('mappedAccountsInScope', () => {
  const accounts = [
    account('checking'),
    account('savings', { offbudget: 1 }),
    account('cash'),
    account('old', { closed: 1 }),
  ];
  const mapped = ['checking', 'savings', 'old'];

  it.each([
    ['all accounts', undefined, ['checking', 'savings']],
    ['on budget', 'onbudget', ['checking']],
    ['off budget', 'offbudget', ['savings']],
    ['a mapped account', 'savings', ['savings']],
    ['an unmapped account', 'cash', []],
    ['a closed mapped account', 'old', []],
    ['uncategorized', 'uncategorized', []],
  ])('covers the open mapped accounts of %s', (_case, id, expected) => {
    expect(mappedAccountsInScope(id, accounts, mapped)).toEqual(expected);
  });
});
