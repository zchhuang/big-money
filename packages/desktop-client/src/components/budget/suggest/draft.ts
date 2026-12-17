import type { CategorySuggestion } from '@actual-app/core/shared/suggested-budget/models';

/** What the person changed, by category; the rest is as suggested. */
export type Draft = Readonly<
  Record<string, { amount?: number; isIncluded?: boolean }>
>;

export function amountOf(category: CategorySuggestion, draft: Draft) {
  return draft[category.id]?.amount ?? category.amount;
}

export function isIncluded(category: CategorySuggestion, draft: Draft) {
  return draft[category.id]?.isIncluded ?? category.isReady;
}

/** What the category has in the month once the draft is applied. */
export function plannedFor(category: CategorySuggestion, draft: Draft) {
  return isIncluded(category, draft)
    ? amountOf(category, draft)
    : category.budgeted;
}
