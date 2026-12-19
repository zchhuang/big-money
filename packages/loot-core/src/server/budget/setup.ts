import type { SetupPlan, SetupResult } from '#shared/suggested-budget/models';

/**
 * Budget setup as one change (L064): makes the group outside the month and its
 * two categories if missing, records the sorted payments, moves the past ones
 * only with `moveExisting`, makes yearly schedules and sets the month's
 * amounts, all checked against what the person saw.
 *
 * The contract is fixed here so the setup page can be built beside it; the
 * writing is track T2 of `plans/w9-3-budget-setup.md`. Nothing calls it yet.
 */
export async function setUpBudget(_plan: SetupPlan): Promise<SetupResult> {
  throw new Error('budget/setup is not built yet');
}
