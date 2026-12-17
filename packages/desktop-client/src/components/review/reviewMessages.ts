import type { ReviewQueueItem } from '@actual-app/core/server/categorization/app';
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
    case 'suggestion-changed':
      return count === 1
        ? t(
            'A suggestion changed before you answered it, so that transaction was left as it was. The new suggestion is shown now.',
          )
        : t(
            '{{count}} suggestions changed before you answered them, so those transactions were left as they were. The new suggestions are shown now.',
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
      return describeCategorized(t, outcome);
    case 'auto':
      return describeAuto(t, outcome);
    case 'added':
      return outcome.count === 1
        ? t('Added {{category}} and put 1 transaction in it.', {
            category: outcome.name,
            interpolation: { escapeValue: false },
          })
        : t('Added {{category}} and put {{count}} transactions in it.', {
            category: outcome.name,
            count: outcome.count,
            interpolation: { escapeValue: false },
          });
    case 'declined':
      return t('{{category}} will not be suggested again.', {
        category: outcome.name,
        interpolation: { escapeValue: false },
      });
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

function describeCategorized(
  t: TFunction,
  { count, saved }: Extract<ReviewOutcome, { kind: 'categorized' }>,
): string {
  const done =
    count === 1
      ? t('Categorized 1 transaction.')
      : t('Categorized {{count}} transactions.', { count });
  if (saved.length === 0) return done;
  // What was saved is an ordinary rule, so this says where to change it.
  const rule =
    saved.length === 1
      ? t(
          '{{payee}} goes to {{category}} from now on. You can change this in Rules.',
          {
            payee: saved[0].payee,
            category: saved[0].category,
          },
        )
      : t(
          'Saved the category of {{count}} payees for next time. You can change these in Rules.',
          { count: saved.length },
        );
  return `${done} ${rule}`;
}

function describeAuto(
  t: TFunction,
  { count, left, isAiStopped }: Extract<ReviewOutcome, { kind: 'auto' }>,
): string {
  const done =
    count === 0
      ? ''
      : count === 1
        ? t('Categorized 1 transaction.')
        : t('Categorized {{count}} transactions.', { count });
  if (left === 0) return done;
  // When the AI stopped, the line about that gives the reason.
  const rest = isAiStopped
    ? left === 1
      ? t('1 still needs a category.')
      : t('{{count}} still need a category.', { count: left })
    : left === 1
      ? t(
          '1 has no suggestion, so choose its category yourself. AI leaves out what Settings does not let it see and anything it is unsure about.',
        )
      : t(
          '{{count}} have no suggestion, so choose those yourself. AI leaves out what Settings does not let it see and anything it is unsure about.',
          { count: left },
        );
  return done ? `${done} ${rest}` : rest;
}

/** A derived row (an opening, a fee) has a second colon: AI never sees it. */
const LINKED_BANK_ROW = /^big-money:[^:]+$/;

/** Whether the server kept the AI from being asked, which Settings can change. */
export function isWithheldFromAi({
  importedId,
  state,
}: Pick<ReviewQueueItem, 'importedId' | 'state'>) {
  return LINKED_BANK_ROW.test(importedId ?? '') && state === 'pending';
}

/** Why Categorize left this row as it was, when the AI itself was working. */
export function describeNoSuggestion(
  t: TFunction,
  {
    importedId,
    state,
    newCategory,
  }: Pick<ReviewQueueItem, 'importedId' | 'state' | 'newCategory'>,
): string {
  if (newCategory) {
    return t(
      'Not categorized: none of your categories fits. AI suggests adding one, above the list.',
    );
  }
  if (!LINKED_BANK_ROW.test(importedId ?? '')) {
    return t(
      'Not categorized: AI only looks at transactions from a linked bank. Choose a category yourself.',
    );
  }
  switch (state) {
    case 'abstained':
      return t(
        'Not categorized: AI was not sure about this one. Choose a category yourself.',
      );
    case 'rejected':
      return t(
        'Not categorized: you dismissed the suggestion for this one. Choose a category yourself.',
      );
    case 'retry':
      return t(
        'Not categorized: AI gave no usable answer. Try again later, or choose a category yourself.',
      );
    default:
      return t(
        'Not categorized: AI was not asked, as this can be a transfer, a person or a business your bank connection does not recognize. Settings says which of these AI may see.',
      );
  }
}

/**
 * Why AI suggestions are not arriving, and whether Settings can mend it. Null
 * when there is nothing to tell: AI is off, or the server is out of reach,
 * which the app shows elsewhere. Someone who just asked for AI is told both.
 */
export function describeAiProblem(
  t: TFunction,
  stopped: { reason: string; problem: string | null },
  hasAsked = false,
): { text: string; isFixedInSettings: boolean } | null {
  if (hasAsked && stopped.reason === 'off') {
    return {
      text: t('AI suggestions are off, so only your corrections were used.'),
      isFixedInSettings: true,
    };
  }
  switch (stopped.problem) {
    case 'consent-needed':
      return {
        text: t('AI suggestions are waiting for your permission.'),
        isFixedInSettings: true,
      };
    case 'daily-cap':
      return {
        text: t(
          "Today's limit of AI calls is used up. Suggestions continue tomorrow.",
        ),
        isFixedInSettings: true,
      };
    case 'provider-quota':
      return {
        text: t(
          "Google's daily limit for AI calls is used up. Suggestions continue after midnight Pacific time.",
        ),
        isFixedInSettings: false,
      };
    case 'too-many-categories':
      return {
        text: t(
          'AI can suggest from up to 300 categories, and this budget has more. Hide the ones you do not use.',
        ),
        isFixedInSettings: false,
      };
    case 'key-missing':
    case 'key-refused':
    case 'billing':
    case 'model-missing':
    case 'model-unknown':
    case 'address-missing':
    case 'address-not-local':
    case 'address-owner-only':
    case 'request-refused':
    case 'redirected':
      return {
        text: t(
          'AI suggestions are not working. The connection test says what is wrong.',
        ),
        isFixedInSettings: true,
      };
    default:
      return hasAsked ||
        stopped.reason === 'rate-limited' ||
        stopped.reason === 'unavailable'
        ? {
            text: t(
              'The AI is not answering at the moment. Suggestions will be asked for again later.',
            ),
            isFixedInSettings: false,
          }
        : null;
  }
}
