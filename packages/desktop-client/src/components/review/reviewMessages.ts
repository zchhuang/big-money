import type { TFunction } from 'i18next';

import type { ReviewOutcome, ReviewProblem } from './useReviewQueue';

/** What went wrong, and what to do about it, in the person's language. */
export function describeReviewProblem(
  t: TFunction,
  problem: ReviewProblem,
): string {
  const count = problem.count;
  switch (problem.error) {
    case 'changed':
      return t(
        'Not undone: a transaction changed since, so its current category was kept.',
      );
    case 'already-categorized':
    case 'not-eligible':
      return count === 1
        ? t(
            'A transaction was categorized or changed elsewhere and left as it is. The queue is up to date now.',
          )
        : t(
            '{{count}} transactions were categorized or changed elsewhere and left as they are. The queue is up to date now.',
            { count },
          );
    case 'invalid-category':
      return t('That category is hidden or was deleted. Choose another.');
    case 'no-suggestion':
      return count === 1
        ? t(
            'A transaction has no suggestion to accept any more. Choose a category for it.',
          )
        : t(
            '{{count}} transactions have no suggestion to accept any more. Choose a category for them.',
            { count },
          );
    case 'pending':
      return t(
        'An earlier change to this transaction was interrupted. Reload the queue to finish it, then try again.',
      );
    case 'invalid-split':
      return t(
        'The parts must add up to the amount, and each needs a category.',
      );
    case 'unavailable':
      return t(
        'The review queue could not be read. Your saved choices are untouched; reload the budget and try again.',
      );
    default:
      return t('That did not work. The queue has been reloaded.');
  }
}

export function describeReviewOutcome(
  t: TFunction,
  outcome: ReviewOutcome,
): string {
  switch (outcome.kind) {
    case 'categorized':
      return outcome.count === 1
        ? t('Categorized 1 transaction.')
        : t('Categorized {{count}} transactions.', { count: outcome.count });
    case 'dismissed':
      return outcome.count === 1
        ? t('Dismissed 1 suggestion.')
        : t('Dismissed {{count}} suggestions.', { count: outcome.count });
    case 'split':
      return t('Split into categorized parts.');
    case 'undone':
      return outcome.count === 1
        ? t('Undid 1 change.')
        : t('Undid {{count}} changes.', { count: outcome.count });
    default:
      return '';
  }
}
