import { theme } from '@actual-app/components/theme';

/** The ground of a month over its budget: Outflow, faint. */
export const overTint = `color-mix(in srgb, ${theme.budgetNumberNegative} 16%, ${theme.tableBackground})`;

/** The ground of the month chosen, a step off the table's. */
export const focusTint = `color-mix(in srgb, ${theme.pageText} 4%, ${theme.tableBackground})`;
