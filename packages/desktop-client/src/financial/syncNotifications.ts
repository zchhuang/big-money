import type { FinancialSyncResult } from '@actual-app/core/server/financial/app';
import { t } from 'i18next';

import type { Notification } from '#notifications/notificationsSlice';

type SyncOutcome = { data: FinancialSyncResult } | { error: string };

/** Whether a sync wrote anything to the budget. */
export function hasLedgerChanges(outcome: SyncOutcome): boolean {
  // A sync that stopped after writing may still have changed rows.
  if ('error' in outcome) return outcome.error === 'financial-sync-incomplete';
  const { ledger } = outcome.data;
  return (
    rowChanges(ledger) +
      ledger.openings.added +
      ledger.openings.updated +
      valuationChanges(ledger) >
    0
  );
}

function valuationChanges(ledger: FinancialSyncResult['ledger']) {
  return ledger.valuations.added + ledger.valuations.updated;
}

/**
 * Investment accounts whose rows were left out because their budget account
 * is on budget (W5.1). Their value is not in the budget at all, so the user
 * is told at once; other held starting balances and market value changes
 * are listed in Review, as held starting balances always were.
 */
function onBudgetInvestments(ledger: FinancialSyncResult['ledger']) {
  return new Set(
    [...ledger.openings.held, ...ledger.valuations.held]
      .filter(h => h.reason === 'on-budget')
      .map(h => h.financialAccountId),
  ).size;
}

function rowChanges(ledger: FinancialSyncResult['ledger']) {
  return ledger.added + ledger.merged + ledger.updated + ledger.removed;
}

/** What the user is told after a bank sync of mapped accounts. */
export function financialSyncNotifications(
  outcome: SyncOutcome,
): Notification[] {
  // Problems stay until dismissed; the routine summary fades on its own.
  return describe(outcome).map(notification =>
    notification.type === 'message'
      ? notification
      : { ...notification, sticky: true },
  );
}

function describe(outcome: SyncOutcome): Notification[] {
  if ('error' in outcome) return [errorNotification(outcome.error)];

  const { refresh, ledger } = outcome.data;
  const notifications: Notification[] = [];
  const changed = hasLedgerChanges(outcome);
  notifications.push({
    type: 'message',
    message: !changed
      ? t('Bank activity is up to date.')
      : rowChanges(ledger) === 0
        ? valuationChanges(ledger) === 0
          ? t('Bank sync set the starting balance to match the bank.')
          : t('Bank sync recorded the market value of your investments.')
        : t(
            'Bank sync added {{added}}, matched {{merged}}, updated {{updated}} and removed {{removed}} transactions.',
            {
              added: ledger.added,
              merged: ledger.merged,
              updated: ledger.updated,
              removed: ledger.removed,
            },
          ),
  });
  if (ledger.held.length > 0) {
    notifications.push({
      type: 'warning',
      message: t(
        '{{count}} bank transactions were held back because they conflict with changes in your budget.',
        { count: ledger.held.length },
      ),
    });
  }
  const onBudget = onBudgetInvestments(ledger);
  if (onBudget > 0) {
    notifications.push({
      type: 'warning',
      message: t(
        '{{count}} investment accounts are mapped to on-budget accounts, so their value was left out. In Bank Sync, map them to off-budget accounts.',
        { count: onBudget },
      ),
    });
  }
  if (refresh.failed.length > 0) {
    notifications.push({
      type: 'warning',
      message: t(
        'Some bank connections could not be refreshed, so the newest activity may be missing. Your budget was updated with the activity already downloaded.',
      ),
      pre: refresh.failed
        .map(({ itemId, error }) => (itemId ? `${itemId}: ${error}` : error))
        .join('\n'),
    });
  }
  return notifications;
}

function errorNotification(error: string): Notification {
  switch (error) {
    case 'financial-sync-incomplete':
      return {
        type: 'warning',
        message: t(
          'Bank sync stopped partway. Your budget is consistent, and the next sync will finish the job.',
        ),
      };
    case 'financial-sync-in-progress':
      return { type: 'message', message: t('A bank sync is already running.') };
    case 'network-failure':
      return {
        type: 'error',
        message: t(
          'The server could not be reached. Nothing was changed; try again.',
        ),
      };
    case 'unauthorized':
    case 'token-expired':
      return {
        type: 'error',
        message: t(
          'Sign in to the server again to sync bank activity. Nothing was changed.',
        ),
      };
    default:
      return {
        type: 'error',
        message: t('Bank sync failed. Nothing was changed.'),
        pre: error,
      };
  }
}
