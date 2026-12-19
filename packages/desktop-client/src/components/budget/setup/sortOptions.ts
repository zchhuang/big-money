import type { SpendingKind } from '@actual-app/core/shared/suggested-budget/models';

/** The answers offered for a payment, by what the app suggests it is. */
const OPTIONS: Record<SpendingKind, readonly SpendingKind[]> = {
  moved: ['moved', 'usual'],
  yearly: ['yearly', 'oneOff', 'usual'],
  oneOff: ['oneOff', 'yearly', 'usual'],
  usual: ['yearly', 'usual'],
};

export function getSortOptions(
  suggested: SpendingKind,
): readonly SpendingKind[] {
  return OPTIONS[suggested];
}
