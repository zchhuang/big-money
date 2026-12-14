import type { AccountEntity } from '@actual-app/core/types/models';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';

import { TestProviders } from '#mocks';

import { AccountMenu } from './Header';

vi.mock('@actual-app/core/platform/client/connection', () => ({
  send: vi.fn(),
  sendCatch: vi.fn(),
  listen: vi.fn(() => vi.fn()),
}));

function account(fields: Partial<AccountEntity>): AccountEntity {
  return {
    id: 'acct-1',
    account_group_id: null,
    name: 'Fixture Checking',
    offbudget: 0,
    closed: 0,
    sort_order: 0,
    last_reconciled: null,
    tombstone: 0,
    account_id: null,
    bank: null,
    bankName: null,
    bankId: null,
    mask: null,
    official_name: null,
    balance_current: null,
    balance_available: null,
    balance_limit: null,
    account_sync_source: null,
    last_sync: null,
    bank_sync_status: null,
    ...fields,
  };
}

function renderMenu(target: AccountEntity) {
  const onMenuSelect = vi.fn();
  render(
    <TestProviders>
      <AccountMenu
        account={target}
        showNetWorthChart={false}
        showReconciled
        isSorted={false}
        onMenuSelect={onMenuSelect}
      />
    </TestProviders>,
  );
  return onMenuSelect;
}

describe('AccountMenu', () => {
  it("lets an account still on Actual's bank sync be unlinked", async () => {
    const onMenuSelect = renderMenu(
      account({ account_id: 'ext-1', account_sync_source: 'simpleFin' }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Unlink account' }),
    );
    expect(onMenuSelect).toHaveBeenCalledWith('unlink');
  });

  it('offers no link or unlink on a plain account', () => {
    renderMenu(account({}));
    expect(screen.getByRole('button', { name: 'Close account' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /link account/i })).toBeNull();
  });
});
