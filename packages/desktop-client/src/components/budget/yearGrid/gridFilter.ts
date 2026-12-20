import type {
  GridCategory,
  GridFlag,
} from '@actual-app/core/shared/budget-year-grid';

/** Every row, or only those with one flag. */
export type GridFilter = 'all' | GridFlag;

export const GRID_FILTERS: readonly GridFilter[] = [
  'all',
  'over',
  'rising',
  'unused',
  'lumpy',
];

export function isShown(filter: GridFilter, category: GridCategory) {
  return filter === 'all' || category.flags.includes(filter);
}

/** How many months fit beside a category's figures in a window this wide. */
export function shownMonthsFor(width: number) {
  return width >= 3000 ? 18 : width >= 1800 ? 12 : 6;
}
