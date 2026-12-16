import { UnreadCount } from '#components/alerts/UnreadCount';
import { ScheduleCount } from '#components/schedules/ScheduleCount';

import { ALERTS_PATH, SCHEDULES_PATH } from './navigationModel';

type LinkCountProps = {
  path: string;
};

/** The count beside a navigation link, for the pages that have one. */
export function LinkCount({ path }: LinkCountProps) {
  if (path === ALERTS_PATH) return <UnreadCount />;
  if (path === SCHEDULES_PATH) return <ScheduleCount />;
  return null;
}
