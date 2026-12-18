import { theme } from '@actual-app/components/theme';
import type { WealthClass } from '@actual-app/core/shared/wealth/wealthModel';

/** A class keeps its color everywhere, whatever else is on screen. */
export const CLASS_COLORS: Record<WealthClass, string> = {
  cash: theme.chartSeries1,
  investment: theme.chartSeries2,
  property: theme.chartSeries3,
  loan: theme.chartSeries4,
  card: theme.chartSeries5,
  other: theme.chartSeries6,
};
