import type { FinancialSyncResult } from '@actual-app/core/server/financial/app';
import { vi } from 'vitest';

import {
  financialSyncNotifications,
  hasLedgerChanges,
} from './syncNotifications';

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
        openings: { added: 0, updated: 0, held: [] },
        valuations: { added: 0, updated: 0, held: [] },
        balances: [],
        transfers: { linked: 0, unlinked: 0, undoneByUser: 0, held: [] },
        refunds: { applied: 0, followed: 0, unapplied: 0, held: [] },
        walletRows: { added: 0, updated: 0, removed: 0, held: [] },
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

  it('counts a starting balance written or brought to the bank as a change', () => {
    for (const openings of [
      { added: 1, updated: 0, held: [] },
      { added: 0, updated: 1, held: [] },
    ]) {
      const outcome = result({ ledger: { openings } });
      expect(hasLedgerChanges(outcome)).toBe(true);
      expect(financialSyncNotifications(outcome)).toEqual([
        {
          type: 'message',
          message: 'Bank sync set the starting balance to match the bank.',
        },
      ]);
    }
    // An opening that was not written is not a change, and not a warning.
    const held = result({
      ledger: {
        openings: {
          added: 0,
          updated: 0,
          held: [{ financialAccountId: 'a', id: null, reason: 'own-history' }],
        },
      },
    });
    expect(hasLedgerChanges(held)).toBe(false);
    expect(financialSyncNotifications(held)).toEqual([
      { type: 'message', message: 'Bank activity is up to date.' },
    ]);
  });

  it('counts market value changes written or brought to the broker as a change', () => {
    for (const valuations of [
      { added: 2, updated: 0, held: [] },
      { added: 0, updated: 1, held: [] },
    ]) {
      const outcome = result({ ledger: { valuations } });
      expect(hasLedgerChanges(outcome)).toBe(true);
      expect(financialSyncNotifications(outcome)).toEqual([
        {
          type: 'message',
          message: 'Bank sync recorded the market value of your investments.',
        },
      ]);
    }
  });

  it('warns once per investment account left out of an on-budget account', () => {
    const outcome = result({
      ledger: {
        openings: {
          added: 0,
          updated: 0,
          held: [{ financialAccountId: 'brk', id: null, reason: 'on-budget' }],
        },
        valuations: {
          added: 0,
          updated: 0,
          held: [
            {
              financialAccountId: 'brk',
              month: '2026-11',
              id: null,
              reason: 'on-budget',
            },
            {
              financialAccountId: 'brk',
              month: '2026-12',
              id: null,
              reason: 'on-budget',
            },
            {
              financialAccountId: 'ira',
              month: '2026-12',
              id: null,
              reason: 'on-budget',
            },
            // Listed in Review, and counted with the other held rows.
            {
              financialAccountId: 'roth',
              month: '2026-12',
              id: 'r',
              reason: 'locked',
            },
          ],
        },
      },
    });
    expect(hasLedgerChanges(outcome)).toBe(false);
    expect(financialSyncNotifications(outcome)).toEqual([
      { type: 'message', message: 'Bank activity is up to date.' },
      // The held count is Review's list: the opening, three months and the
      // reconciled one.
      expect.objectContaining({
        type: 'warning',
        message:
          '5 bank transactions were held back because they conflict with changes in your budget.',
      }),
      {
        type: 'warning',
        sticky: true,
        message:
          '2 investment accounts are mapped to on-budget accounts, so their value was left out. In Bank Sync, map them to off-budget accounts.',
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

  it('counts only what the held list shows, with openings, and opens Review', () => {
    const openReview = vi.fn();
    const notifications = financialSyncNotifications(
      result({
        ledger: {
          held: [
            { canonicalId: 'a', id: 'row-a', reason: 'locked' },
            { canonicalId: 'b', id: null, reason: 'missing-row' },
            // The user's own choice: not in the list, not counted.
            { canonicalId: 'c', id: 'row-c', reason: 'deleted-by-user' },
          ],
          openings: {
            added: 0,
            updated: 0,
            held: [
              { financialAccountId: 'f1', id: 'row-o', reason: 'locked' },
              { financialAccountId: 'f2', id: null, reason: 'own-history' },
            ],
          },
        },
      }),
      { openReview },
    );
    const warnings = notifications.filter(n => n.type === 'warning');
    expect(warnings).toEqual([
      expect.objectContaining({
        sticky: true,
        message:
          '3 bank transactions were held back because they conflict with changes in your budget.',
        button: { title: 'Review', action: openReview },
      }),
    ]);
    void warnings[0].button?.action();
    expect(openReview).toHaveBeenCalledTimes(1);
  });

  it('names one held transaction in the singular', () => {
    const [, warning] = financialSyncNotifications(
      result({
        ledger: { held: [{ canonicalId: 'a', id: 'row-a', reason: 'split' }] },
      }),
      { openReview: vi.fn() },
    );
    expect(warning.message).toBe(
      '1 bank transaction was held back because it conflicts with changes in your budget.',
    );
  });

  it("raises no held warning for the user's own choices alone", () => {
    expect(
      financialSyncNotifications(
        result({
          ledger: {
            held: [
              { canonicalId: 'c', id: 'row-c', reason: 'deleted-by-user' },
            ],
            openings: {
              added: 0,
              updated: 0,
              held: [
                { financialAccountId: 'f', id: null, reason: 'own-history' },
              ],
            },
          },
        }),
        { openReview: vi.fn() },
      ),
    ).toEqual([{ type: 'message', message: 'Bank activity is up to date.' }]);
  });

  it("tells apart transactions Actual's import left out, which the list cannot show", () => {
    const notifications = financialSyncNotifications(
      result({
        ledger: {
          held: [
            { canonicalId: 'n1', id: null, reason: 'not-imported' },
            { canonicalId: 'n2', id: null, reason: 'not-imported' },
          ],
        },
      }),
      { openReview: vi.fn() },
    );
    expect(notifications.slice(1)).toEqual([
      {
        type: 'warning',
        sticky: true,
        message:
          "2 bank transactions were not imported this time: Actual's import left them out, for example to match a transaction already in your budget. The next sync tries again.",
      },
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
