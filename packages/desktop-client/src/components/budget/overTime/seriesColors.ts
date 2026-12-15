import { theme } from '@actual-app/components/theme';

/** By `colorIndex`; the last is for the groups that fold into the rest. */
export const SERIES_COLORS = [
  theme.chartSeries1,
  theme.chartSeries2,
  theme.chartSeries5,
  theme.chartSeries3,
  theme.chartSeries4,
  theme.chartSeries6,
] as const;
