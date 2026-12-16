import type { Decision } from './types';

/** The person's choices for a merchant before its category is saved. */
const MIN_CHOICES = 2;
/** How many of a merchant's latest transactions must agree. */
const LATEST = 5;

export type CategorizedTransaction = { id: string; category: string };

/**
 * The category to save for a merchant, or null. Only the person's own choices
 * count: a category they picked, or a suggestion they saw and accepted. One
 * that was applied unseen says nothing either way. A merchant whose latest
 * transactions differ is mixed, and gets none.
 *
 * `latest`: the merchant's categorized transactions, newest first.
 */
export function categoryToSave(
  decisions: readonly Decision[],
  latest: readonly CategorizedTransaction[],
): string | null {
  const byTransaction = new Map<string, Decision>();
  for (const decision of decisions) {
    if (decision.status === 'applied') {
      byTransaction.set(decision.transactionId, decision);
    }
  }
  const standing = latest.map(({ id, category }) => {
    const decision = byTransaction.get(id);
    // Changed since: whoever changed it decided, not the review.
    const stands = decision?.category === category ? decision : undefined;
    return {
      category,
      isUnseen: !!stands?.suggestion && !stands.seen,
      // A part of a split says what was in it, not what the merchant is.
      isChoice:
        !!stands && !stands.splitParent && (!stands.suggestion || stands.seen),
    };
  });
  const recent = standing.filter(t => !t.isUnseen).slice(0, LATEST);
  const category = recent[0]?.category;
  if (
    !category ||
    recent.some(t => t.category !== category) ||
    recent.filter(t => t.isChoice).length < MIN_CHOICES
  ) {
    return null;
  }
  return category;
}
