import { NavigationCount } from '#components/navigation/NavigationCount';

import { useScheduleAttention } from './useScheduleAttention';

/** Overdue and found payments, beside Schedules in the navigation. */
export function ScheduleCount() {
  return <NavigationCount {...useScheduleAttention()} />;
}
