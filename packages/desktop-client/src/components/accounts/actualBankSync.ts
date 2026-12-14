import type { AccountEntity } from '@actual-app/core/types/models';

/**
 * Whether an open account is still linked to one of Actual's own bank-sync
 * providers (GoCardless, SimpleFIN, Pluggy.ai and the rest), as a budget made
 * before Big Money went Plaid-only can be. Big Money no longer syncs these,
 * so such an account is offered "Unlink account" to become a plain one.
 */
export function isOnActualBankSync(
  account: Pick<AccountEntity, 'account_id' | 'account_sync_source' | 'closed'>,
): boolean {
  if (account.closed) return false;
  return !!account.account_sync_source || !!account.account_id;
}
