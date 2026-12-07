import type { FinancialSyncResult } from '@actual-app/core/server/financial/app';

import { financialSyncNotifications } from './syncNotifications';

function result(
  overrides: {
    ledger?: Partial<FinancialSyncResult['ledger']>;
    refresh?: Partial<FinancialSyncResult['refresh']>;
  } = {},
): { data: FinancialSyncResult } {
  return {
    data: {
      refresh: {
        configured: true,
        refreshed: 1,
        failed: [],
        ...overrides.refresh,
      },
      ledger: {
        added: 0,
        merged: 0,
        updated: 0,
        removed: 0,
        held: [],
        excluded: 0,
        ...overrides.ledger,
      },
    },
  };
}

describe('financialSyncNotifications', () => {
  it('reports the counts of a sync that changed the budget', () => {
    expect(
      financialSyncNotifications(
        result({ ledger: { added: 3, merged: 1, updated: 2, removed: 4 } }),
      ),
    ).toEqual([
      {
        type: 'message',
        message:
          'Bank sync added 3, matched 1, updated 2 and removed 4 transactions.',
      },
    ]);
  });

  it('says the budget is up to date when nothing changed', () => {
    expect(financialSyncNotifications(result())).toEqual([
      { type: 'message', message: 'Bank activity is up to date.' },
    ]);
  });

  it('warns about held rows and connections that could not be refreshed', () => {
    const notifications = financialSyncNotifications(
      result({
        ledger: {
          held: [
            { canonicalId: 'a', id: 'row-a', reason: 'locked' },
            { canonicalId: 'b', id: null, reason: 'missing-row' },
          ],
        },
        refresh: {
          refreshed: 1,
          failed: [
            { itemId: 'item-b', error: 'plaid-provider-error' },
            { itemId: null, error: 'network-failure' },
          ],
        },
      }),
    );
    expect(notifications.slice(1)).toEqual([
      expect.objectContaining({
        type: 'warning',
        sticky: true,
        message: expect.stringMatching(/^2 bank transactions were held back/),
      }),
      expect.objectContaining({
        type: 'warning',
        pre: 'item-b: plaid-provider-error\nnetwork-failure',
      }),
    ]);
  });

  it.each([
    ['financial-sync-incomplete', 'warning', /next sync will finish/],
    ['financial-sync-in-progress', 'message', /already running/],
    ['network-failure', 'error', /Nothing was changed/],
    ['token-expired', 'error', /Sign in to the server again/],
    ['financial-invalid-budget-currency', 'error', /Nothing was changed/],
  ])('explains the %s error', (error, type, message) => {
    const [notification, ...rest] = financialSyncNotifications({ error });
    expect(rest).toEqual([]);
    expect(notification).toEqual(
      expect.objectContaining({
        type,
        message: expect.stringMatching(message),
      }),
    );
    // Problems stay on screen until the user dismisses them.
    expect(notification.sticky).toBe(type === 'message' ? undefined : true);
  });
});
