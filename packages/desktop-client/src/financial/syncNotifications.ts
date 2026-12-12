import type { FinancialSyncResult } from '@actual-app/core/server/financial/app';
import { isListedHeldReason } from '@actual-app/core/shared/held';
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
 * is on budget (W5.1): one hold each, on the account's opening. They have a
 * warning of their own, so the held count leaves them out.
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

type SyncNotificationActions = {
  /** Opens Review, where the held list is. */
  openReview?: () => void;
};

/** What the user is told after a bank sync of mapped accounts. */
export function financialSyncNotifications(
  outcome: SyncOutcome,
  actions: SyncNotificationActions = {},
): Notification[] {
  // Problems stay until dismissed; the routine summary fades on its own.
  return describe(outcome, actions).map(notification =>
    notification.type === 'message'
      ? notification
      : { ...notification, sticky: true },
  );
}

function describe(
  outcome: SyncOutcome,
  { openReview }: SyncNotificationActions,
): Notification[] {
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
  // What the held list in Review shows, openings included, so the count is
  // the list's; the user's own choices are not counted (shared/held.ts).
  // An on-budget investment account has its own warning below, so it is
  // counted there, once.
  const listed = [
    ...ledger.held,
    ...ledger.openings.held,
    ...ledger.valuations.held,
  ].filter(
    h => isListedHeldReason(h.reason) && h.reason !== 'on-budget',
  ).length;
  if (listed > 0) {
    notifications.push({
      type: 'warning',
      message: t(
        '{{count}} bank transactions were held back because they conflict with changes in your budget.',
        {
          count: listed,
          defaultValue_one:
            '{{count}} bank transaction was held back because it conflicts with changes in your budget.',
        },
      ),
      ...(openReview && { button: { title: t('Review'), action: openReview } }),
    });
  }
  // Rows Actual's import did not write: only the import knows, so the list
  // cannot show them, and the next sync adds them again.
  const notImported = ledger.held.filter(
    h => h.reason === 'not-imported',
  ).length;
  if (notImported > 0) {
    notifications.push({
      type: 'warning',
      message: t(
        "{{count}} bank transactions were not imported this time: Actual's import left them out, for example to match a transaction already in your budget. The next sync tries again.",
        {
          count: notImported,
          defaultValue_one:
            "{{count}} bank transaction was not imported this time: Actual's import left it out, for example to match a transaction already in your budget. The next sync tries again.",
        },
      ),
    });
  }
  const onBudget = onBudgetInvestments(ledger);
  if (onBudget > 0) {
    notifications.push({
      type: 'warning',
      message: t(
        '{{count}} investment accounts are mapped to on-budget accounts, so their value was left out. In Bank Sync, map them to off-budget accounts.',
        {
          count: onBudget,
          defaultValue_one:
            '{{count}} investment account is mapped to an on-budget account, so its value was left out. In Bank Sync, map it to an off-budget account.',
        },
      ),
      ...(openReview && { button: { title: t('Review'), action: openReview } }),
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
