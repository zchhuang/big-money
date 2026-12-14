import type { AccountEntity } from '@actual-app/core/types/models';

import { isOnActualBankSync } from './actualBankSync';

type Fields = Pick<
  AccountEntity,
  'account_id' | 'account_sync_source' | 'closed'
>;

describe('isOnActualBankSync', () => {
  it.each<[string, Fields, boolean]>([
    [
      'an account SimpleFIN still syncs',
      { account_sync_source: 'simpleFin', account_id: 'ext-1', closed: 0 },
      true,
    ],
    [
      'an account with only a provider account id left',
      { account_sync_source: null, account_id: 'ext-2', closed: 0 },
      true,
    ],
    [
      'a plain or Plaid-mapped account',
      { account_sync_source: null, account_id: null, closed: 0 },
      false,
    ],
    [
      'a closed account that was linked',
      { account_sync_source: 'goCardless', account_id: 'ext-3', closed: 1 },
      false,
    ],
  ])('%s → %s', (_name, account, expected) => {
    expect(isOnActualBankSync(account)).toBe(expected);
  });
});
