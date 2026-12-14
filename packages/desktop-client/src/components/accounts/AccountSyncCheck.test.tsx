import { MemoryRouter, Route, Routes } from 'react-router';

import type { AccountEntity } from '@actual-app/core/types/models';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { accountQueries } from '#accounts/queries';
import { createTestQueryClient, TestProviders } from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';

import { AccountSyncCheck } from './AccountSyncCheck';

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

function renderBanner(target: AccountEntity) {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(accountQueries.lists(), [target]);
  render(
    <MemoryRouter initialEntries={[`/accounts/${target.id}`]}>
      <TestProviders queryClient={queryClient}>
        <Routes>
          <Route path="/accounts/:id" element={<AccountSyncCheck />} />
        </Routes>
      </TestProviders>
    </MemoryRouter>,
  );
}

const banner = 'This account stopped updating.';

describe('AccountSyncCheck', () => {
  it("offers only Unlink for a failed account on Actual's bank sync", async () => {
    const unlinked: unknown[] = [];
    setHandlers({ 'account-unlink': args => void unlinked.push(args) });
    renderBanner(
      account({
        account_id: 'ext-1',
        account_sync_source: 'goCardless',
        bank: 'bank-1',
        bank_sync_status: 'reauth-required',
      }),
    );

    await userEvent.click(screen.getByRole('button', { name: banner }));

    // The popover's only action (react-aria adds unnamed dismiss buttons).
    const actions = screen
      .getAllByRole('button')
      .map(button => button.textContent)
      .filter(Boolean);
    expect(actions).toEqual(['Unlink account']);
    await userEvent.click(
      screen.getByRole('button', { name: 'Unlink account' }),
    );
    await waitFor(() => expect(unlinked).toEqual([{ id: 'acc-1' }]));
  });

  it.each<[string, Partial<AccountEntity>]>([
    [
      'the account is not linked to a bank sync service',
      { bank_sync_status: 'reauth-required' },
    ],
    [
      'the last update did not fail',
      {
        account_id: 'ext-1',
        account_sync_source: 'simpleFin',
        bank_sync_status: 'ok',
      },
    ],
  ])('shows nothing when %s', (_name, fields) => {
    renderBanner(account(fields));
    expect(screen.queryByRole('button', { name: banner })).toBeNull();
  });
});
