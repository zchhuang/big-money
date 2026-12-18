import type { EquityTimelinePoint } from '@actual-app/core/types/models';

export type VestingChartPoint = {
  date: string;
  /** The vested value, in cents; for drawing only. */
  value: number;
  /** Drawn solid: up to today. */
  past: number | null;
  /** Drawn dashed: from today on, what is still to vest. */
  future: number | null;
  isToday: boolean;
};

/**
 * The timeline split at today: a solid line for what has vested, a dashed
 * one for what will, meeting on today's value. A step holds its value until
 * the next vest day.
 */
export function vestingPoints(
  timeline: readonly EquityTimelinePoint[],
  today: string,
): VestingChartPoint[] {
  const points = timeline.map(point => ({
    date: point.date,
    value: Number(point.value.minor),
  }));
  if (points.length === 0) return [];
  let todayValue = 0;
  for (const point of points) {
    if (point.date <= today) todayValue = point.value;
  }
  const withToday = points.some(point => point.date === today)
    ? points
    : [...points, { date: today, value: todayValue }].sort((a, b) =>
        a.date.localeCompare(b.date),
      );
  return withToday.map(point => ({
    ...point,
    past: point.date <= today ? point.value : null,
    future: point.date >= today ? point.value : null,
    isToday: point.date === today,
  }));
}
