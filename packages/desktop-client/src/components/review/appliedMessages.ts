import type {
  AppliedKind,
  AutomaticItem,
} from '@actual-app/core/server/categorization/app';
import type { TFunction } from 'i18next';

import type { AppliedOutcome } from './useAutomaticReview';

/** Why this category, as the queue says it of a suggestion. */
export function appliedReason(
  t: TFunction,
  { source, model }: Pick<AutomaticItem, 'source' | 'model'>,
): string | null {
  switch (source) {
    case 'ai':
      return model
        ? t('suggested by AI ({{model}})', { model })
        : t('suggested by AI');
    case 'correction':
      return t('from your corrections');
    case 'rule':
      return t('matches your rule');
    default:
      return null;
  }
}

/** What put the categories of one run there. */
export function appliedKindLabel(t: TFunction, kind: AppliedKind): string {
  switch (kind) {
    case 'categorize':
      return t('Categorize');
    case 'saved':
      return t('Saved categories, as they arrived');
    default:
      return t('After a bank sync');
  }
}

export function describeAppliedOutcome(
  t: TFunction,
  outcome: AppliedOutcome,
): string {
  switch (outcome.kind) {
    case 'changed': {
      const { saved } = outcome;
      if (saved.length === 0) return t('Changed.');
      // What was saved is an ordinary rule, so this says where to change it.
      return saved.length === 1
        ? t(
            'Changed. {{payee}} goes to {{category}} from now on. You can change this in Rules.',
            { payee: saved[0].payee, category: saved[0].category },
          )
        : t(
            'Changed. Saved the category of {{count}} payees for next time. You can change these in Rules.',
            { count: saved.length },
          );
    }
    case 'confirmed':
      return outcome.count === 1
        ? t('Marked 1 as right.')
        : t('Marked {{count}} as right.', { count: outcome.count });
    case 'undone':
      return outcome.count === 1
        ? t('Undid 1. It waits in the queue below.')
        : t('Undid {{count}}. They wait in the queue below.', {
            count: outcome.count,
          });
    case 'moved-on':
      return t(
        'That category was changed elsewhere since, so it was left as it is.',
      );
    default:
      return t('That did not work. Try again.');
  }
}
