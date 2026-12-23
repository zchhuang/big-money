import { collectionThrough } from '@actual-app/core/shared/account-collections';
import type {
  ChangePeriod,
  WealthClass,
  WealthRange,
} from '@actual-app/core/shared/wealth/wealthModel';
import {
  isConnected,
  linksByAccount,
} from '@actual-app/core/shared/wealth/wealthSources';
import type { WealthSources } from '@actual-app/core/shared/wealth/wealthSources';
import type { BankConnectionEntity } from '@actual-app/core/types/models';
import type { TFunction } from 'i18next';

import {
  connectionStatus,
  formatAge,
} from '#components/banksync/connectionStatus';

export function classLabel(t: TFunction, entry: WealthClass): string {
  switch (entry) {
    case 'cash':
      return t('Cash');
    case 'investment':
      return t('Investments');
    case 'property':
      return t('Property');
    case 'card':
      return t('Credit cards');
    case 'loan':
      return t('Loans');
    default:
      return t('Other');
  }
}

/** What a change is measured over; null when not a whole range. */
export function rangeLabel(
  t: TFunction,
  range: WealthRange | null,
  since: string,
): string {
  switch (range) {
    case '1W':
      return t('past 7 days');
    case '1M':
      return t('past month');
    case '3M':
      return t('past 3 months');
    case '6M':
      return t('past 6 months');
    case '1Y':
      return t('past year');
    default:
      return t('since {{date}}', { date: since });
  }
}

/** The period a change is measured over, after its figure. */
export function periodLabel(t: TFunction, period: ChangePeriod): string {
  switch (period) {
    case 'day':
      return t('today');
    case 'week':
      return t('past 7 days');
    default:
      return t('this month');
  }
}

/** A connection that stopped, or is about to: the person has to act. */
export function needsAction({ health }: BankConnectionEntity): boolean {
  return (
    health.state === 'action_needed' || health.action === 'reauthorize_soon'
  );
}

/** DESIGN.md's true minus, as wide as the plus sign in the figure face. */
export function withMinus(figure: string): string {
  return figure.replace('-', '−');
}

export type Freshness = { label: string; isProblem: boolean };

/**
 * How current a connected account's balance is: the first problem among its
 * connections, else the oldest time one was read. Null when never recorded.
 */
export function accountFreshness(
  t: TFunction,
  accountId: string,
  sources: WealthSources,
  now: number,
): Freshness | null {
  let oldest: string | null = null;
  for (const account of linksByAccount(sources).get(accountId) ?? []) {
    // Nothing updates it any more, yet its last balance still counts.
    if (!isConnected(account, sources.connections)) {
      return { label: `! ${t('disconnected')}`, isProblem: true };
    }
    for (const { provider, connectionId } of account.connections) {
      const connection = sources.connections?.find(
        entry =>
          entry.provider === provider && entry.connectionId === connectionId,
      );
      if (connection && needsAction(connection)) {
        return {
          label: connectionStatus(t, connection.health, now).label,
          isProblem: true,
        };
      }
      const collection = collectionThrough(account, provider, connectionId);
      if (collection?.missing) {
        return { label: `! ${t('not in last refresh')}`, isProblem: true };
      }
      const seenAt = collection?.seenAt ?? null;
      if (seenAt !== null && (oldest === null || seenAt < oldest)) {
        oldest = seenAt;
      }
    }
  }
  return oldest === null
    ? null
    : { label: formatAge(t, oldest, now), isProblem: false };
}
