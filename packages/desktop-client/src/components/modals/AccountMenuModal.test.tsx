import type { AccountEntity } from '@actual-app/core/types/models';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { accountQueries } from '#accounts/queries';
import { createTestQueryClient, TestProviders } from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';

import { AccountMenuModal } from './AccountMenuModal';

const setHandlers = installFakeBackend();

function account(fields: Partial<AccountEntity>): AccountEntity {
  return {
    id: 'acc-1',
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
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(accountQueries.lists(), [target]);
  render(
    <TestProviders queryClient={queryClient}>
      <AccountMenuModal
        accountId={target.id}
        onSave={vi.fn()}
        onCloseAccount={vi.fn()}
        onReopenAccount={vi.fn()}
        onEditNotes={vi.fn()}
      />
    </TestProviders>,
  );
}

describe('AccountMenuModal', () => {
  it("unlinks an account still on Actual's bank sync from a phone", async () => {
    const unlinked: unknown[] = [];
    setHandlers({ 'account-unlink': args => void unlinked.push(args) });
    renderMenu(
      account({ account_id: 'ext-1', account_sync_source: 'simpleFin' }),
    );

    await userEvent.click(await screen.findByText('Unlink account'));

    await waitFor(() => expect(unlinked).toEqual([{ id: 'acc-1' }]));
  });

  it('offers no Unlink for an account that is not linked', async () => {
    renderMenu(account({}));

    expect(await screen.findByText('Close account')).toBeVisible();
    expect(screen.queryByText('Unlink account')).toBeNull();
  });
});
