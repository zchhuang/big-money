import { theme } from '@actual-app/components/theme';

import type { WealthClass } from './wealthModel';

/** A class keeps its color everywhere, whatever else is on screen. */
export const CLASS_COLORS: Record<WealthClass, string> = {
  cash: theme.chartSeries1,
  investment: theme.chartSeries2,
  loan: theme.chartSeries4,
  card: theme.chartSeries5,
  other: theme.chartSeries6,
};
