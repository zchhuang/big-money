import type { TransferHeldReason } from '@actual-app/core/server/financial-sync/transfers';
import type { TFunction } from 'i18next';

import type { TransferNotice } from './useTransferReview';

/** Why a link the budget should make is not made, in the person's words. */
export function describeHeldReason(
  t: TFunction,
  reason: TransferHeldReason,
): string {
  switch (reason) {
    case 'link-on-its-way':
      return t('waiting for another device');
    case 'categorized':
      return t('? has a category');
    case 'reconciled':
      return t('a side is reconciled');
    case 'split':
      return t('a side is split');
    case 'linked-elsewhere':
      return t('a side is in another transfer');
    case 'row-missing':
      return t('a side is not in this budget');
    default:
      return '';
  }
}

export function describeTransferNotice(
  t: TFunction,
  notice: TransferNotice,
): string {
  if (notice.kind === 'problem') {
    switch (notice.error) {
      case 'financial-transfer-changed':
        return t(
          'This transfer changed since the list loaded. The list is up to date now.',
        );
      case 'financial-transfer-conflict':
        return t(
          'Not undone: one of these transactions is now part of another transfer.',
        );
      case 'financial-transfer-not-found':
        return t('This transfer is gone: the bank removed one side.');
      case 'financial-transfer-not-one-account':
        return t(
          'These transactions are no longer both in one account, or one is reconciled or split. Nothing changed.',
        );
      case 'financial-transfer-combine-failed':
        return t('The transactions could not be changed. Nothing changed.');
      case 'financial-transfer-restore-failed':
        return t(
          'The transactions could not be changed, and this transfer could not be put back in the list. Both transactions are unchanged in their account.',
        );
      default:
        return t('The transfer could not be changed. Try again.');
    }
  }
  const later = notice.applied
    ? ''
    : ' ' + t('Your budget changes at the next sync.');
  switch (notice.outcome) {
    case 'linked':
      return t('Linked as a transfer.') + later;
    case 'rejected':
      return t('Marked as not a transfer.') + later;
    case 'unlinked':
      return t('Unlinked. Both transactions are back as they were.') + later;
    case 'categorized':
      return t('Both transactions have the category.');
    case 'deleted':
      return t('Both transactions are deleted.');
    case 'undone':
      return t('Undone.') + later;
    case 'matched':
      return t('Matched.') + later;
    case 'kept-apart':
      return t('Kept apart.') + later;
    default:
      return '';
  }
}
