import type { RefundHeldReason } from '@actual-app/core/server/financial-sync/refunds';
import type { TFunction } from 'i18next';

import type { RefundNotice } from './useRefundReview';

/** Why the budget does not apply a match, in the person's words. */
export function describeRefundHeld(
  t: TFunction,
  reason: RefundHeldReason,
): string {
  switch (reason) {
    case 'applied-on-its-way':
      return t('waiting for another device');
    case 'row-missing':
      return t('a row is not in this budget');
    case 'reconciled':
      return t('it is reconciled');
    case 'off-budget':
      return t('in an off-budget account');
    case 'split':
      return t('it is split');
    case 'linked-elsewhere':
      return t('it is in a transfer');
    case 'purchase-uncategorized':
      return t('the purchase has no category');
    case 'split-partial':
      return t('part of a split purchase');
    case 'categorized':
      return t('? has a category');
    case 'categorized-by-you':
      return t('you changed its category');
    default:
      return '';
  }
}

// Why the budget holds a match, as the end of a sentence in a message.
function heldClause(t: TFunction, reason: RefundHeldReason): string {
  switch (reason) {
    case 'applied-on-its-way':
      return t('another device applies it, and it arrives with the next sync');
    case 'row-missing':
      return t('one of its rows is not in this budget');
    case 'reconciled':
      return t('one of its rows is reconciled');
    case 'off-budget':
      return t('it is in an off-budget account');
    case 'split':
      return t('the money in is split');
    case 'linked-elsewhere':
      return t('one of its rows is in a transfer');
    case 'purchase-uncategorized':
      return t('the purchase has no category');
    case 'split-partial':
      return t('it pays back part of a split purchase');
    case 'categorized':
      return t('it has a category of its own');
    case 'categorized-by-you':
      return t('you changed its category');
    default:
      return t('the budget cannot apply it yet');
  }
}

/** The share a repayment is of its purchase, as a word. */
export function describeShare(t: TFunction, share: number): string {
  switch (share) {
    case 1:
      return t('all');
    case 2:
      return t('half');
    case 3:
      return t('a third');
    case 4:
      return t('a quarter');
    case 5:
      return t('a fifth');
    case 6:
      return t('a sixth');
    default:
      return t('part');
  }
}

export function describeRefundNotice(
  t: TFunction,
  notice: RefundNotice,
): string {
  if (notice.kind === 'problem') {
    switch (notice.error) {
      case 'financial-refund-changed':
        return t(
          'This match changed since the list loaded. The list is up to date now.',
        );
      case 'financial-refund-not-found':
        return t('This match is gone: the bank removed one of its rows.');
      case 'financial-refund-conflict':
        return t('Not undone: this refund now pays back another purchase.');
      case 'financial-refund-over-purchase':
        return t('Not matched: the purchase is already paid back in full.');
      case 'financial-refund-pick-not-allowed':
        return t(
          'These two cannot be matched: one is pending, in a transfer, or more than the purchase.',
        );
      case 'financial-refund-not-bank-row':
        return t('Only transactions from a connected bank can be matched.');
      default:
        return t('The match could not be changed. Try again.');
    }
  }
  if (notice.outcome === 'undone' && notice.incomplete) {
    return t(
      'Undone, except for the match it replaced: that one changed since, so it stays as it is.',
    );
  }
  if (notice.held) {
    const reason = heldClause(t, notice.held);
    const options = { reason, interpolation: { escapeValue: false } };
    switch (notice.outcome) {
      case 'matched':
      case 'picked':
        return t(
          'Matched. Its category stays as it is for now: {{reason}}.',
          options,
        );
      case 'undone':
        // Back to an automatic match over the inflow's own category: the
        // budget gave that category back, and the row asks again.
        return notice.held === 'categorized'
          ? t('Undone. The match waits for you again: {{reason}}.', options)
          : t(
              'Undone. The budget keeps it as it is for now: {{reason}}.',
              options,
            );
      default:
        return t(
          'Done. The budget keeps it as it is for now: {{reason}}.',
          options,
        );
    }
  }
  const later = notice.applied
    ? ''
    : ' ' + t('Your budget changes at the next sync.');
  switch (notice.outcome) {
    case 'matched':
    case 'picked':
      return t("Matched. It now has its purchase's category.") + later;
    case 'rejected':
      return t('Marked as not a match.') + later;
    case 'unmatched':
      return t('Unmatched. It has its own category back.') + later;
    case 'undone':
      return t('Undone.') + later;
    default:
      return '';
  }
}
