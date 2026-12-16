import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import type { FinancialSyncResult } from '@actual-app/core/server/financial/app';
import type { AccountEntity } from '@actual-app/core/types/models';
import { renderHook, waitFor } from '@testing-library/react';

import { accountQueries } from '#accounts/queries';
import { ServerProvider } from '#components/ServerContext';
import { financialQueries } from '#financial/queries';
import {
  configureTestAppStore,
  createTestQueryClient,
  TestProviders,
} from '#mocks';
import { installFakeBackend } from '#mocks/fakeBackend';
import { mergeSyncedPrefs } from '#prefs/prefsSlice';
import { loadUserData } from '#users/usersSlice';

import {
  isAutomaticSyncDue,
  parseBankSyncInterval,
  useAutomaticBankSync,
} from './useAutomaticBankSync';

const setHandlers = installFakeBackend();

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const NOW = 1_700_000_000_000;

function account(overrides: Partial<AccountEntity> = {}): AccountEntity {
  return {
    id: 'acct-checking',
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
    ...overrides,
  };
}

describe('parseBankSyncInterval', () => {
  it('treats unset, zero and invalid values as off', () => {
    for (const value of [undefined, '', '0', 'not a number', '-60']) {
      expect(parseBankSyncInterval(value)).toBe(0);
    }
  });

  it('converts minutes to milliseconds', () => {
    expect(parseBankSyncInterval('60')).toBe(HOUR);
  });
});

describe('isAutomaticSyncDue', () => {
  const base = {
    now: NOW,
    intervalMs: HOUR,
    lastAutomaticRun: undefined,
    mappedAccounts: [account()],
    isServerOnline: true,
  };

  it('is due for a Plaid-mapped account this device has not refreshed', () => {
    expect(isAutomaticSyncDue(base)).toBe(true);
  });

  it.each([
    ['the server is unreachable', { isServerOnline: false }],
    ['automatic updates are off', { intervalMs: 0 }],
    ['no account is mapped from Plaid', { mappedAccounts: [] }],
    [
      'the only mapped account is closed',
      { mappedAccounts: [account({ closed: 1 })] },
    ],
    [
      'the only mapped account is deleted',
      { mappedAccounts: [account({ tombstone: 1 })] },
    ],
    [
      'this device refreshed within the interval',
      { lastAutomaticRun: NOW - 10 * MINUTE },
    ],
  ])('is not due when %s', (_name, overrides) => {
    expect(isAutomaticSyncDue({ ...base, ...overrides })).toBe(false);
  });

  it('is due again once the interval has passed', () => {
    expect(isAutomaticSyncDue({ ...base, lastAutomaticRun: NOW - HOUR })).toBe(
      true,
    );
  });
});

describe('useAutomaticBankSync', () => {
  function renderWith({ mapped }: { mapped: boolean }) {
    const financialSync = vi.fn((): { data: FinancialSyncResult } => ({
      data: {
        refresh: { configured: true, refreshed: 1, failed: [] },
        ledger: {
          added: 0,
          addedIds: [],
          merged: 0,
          updated: 0,
          removed: 0,
          held: [],
          excluded: 0,
          openings: { added: 0, updated: 0, held: [] },
          valuations: { added: 0, updated: 0, held: [] },
          balances: [],
          transfers: { linked: 0, unlinked: 0, undoneByUser: 0, held: [] },
          refunds: { applied: 0, followed: 0, unapplied: 0, held: [] },
          walletRows: { added: 0, updated: 0, removed: 0, held: [] },
        },
      },
    }));
    setHandlers({
      'get-server-url': () => 'https://bigmoney.test',
      'get-server-version': () => ({ version: '1.0.0' }),
      'subscribe-get-login-methods': () => ({ methods: [] }),
      'subscribe-needs-bootstrap': () => ({ error: 'network-failure' }),
      'financial-sync': financialSync,
    });
    // The budget's accounts and the server's financial accounts, as loaded.
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(accountQueries.lists(), [account()]);
    queryClient.setQueryData(financialQueries.accounts().queryKey, [
      {
        id: 'fin-checking',
        actualAccountId: mapped ? 'acct-checking' : null,
      },
    ] as never);
    const store = configureTestAppStore({ queryClient });
    store.dispatch(
      loadUserData({
        data: {
          offline: false,
          userName: 'owner',
          userId: 'owner',
          displayName: 'Owner',
          permission: 'ADMIN',
          loginMethod: 'password',
          tokenExpired: false,
          serverPrefs: {},
        },
      }),
    );
    store.dispatch(mergeSyncedPrefs({ 'bank-sync-interval': '60' }));
    renderHook(() => useAutomaticBankSync(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter>
          <TestProviders store={store} queryClient={queryClient}>
            <ServerProvider>{children}</ServerProvider>
          </TestProviders>
        </MemoryRouter>
      ),
    });
    return financialSync;
  }

  it('brings Plaid data into the budget without a click', async () => {
    const financialSync = renderWith({ mapped: true });
    await waitFor(() => expect(financialSync).toHaveBeenCalledTimes(1));
  });

  it('runs nothing when no budget account is mapped from Plaid', async () => {
    const financialSync = renderWith({ mapped: false });
    // Give the queries and the first check time to settle.
    await new Promise(resolve => setTimeout(resolve, 300));
    expect(financialSync).not.toHaveBeenCalled();
  });
});
