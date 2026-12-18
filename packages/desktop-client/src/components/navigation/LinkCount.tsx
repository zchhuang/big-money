import { UnreadCount } from '#components/alerts/UnreadCount';
import { ReviewCount } from '#components/review/ReviewCount';
import { ScheduleCount } from '#components/schedules/ScheduleCount';

import { ACCOUNTS_PATH, ALERTS_PATH, SCHEDULES_PATH } from './navigationModel';

type LinkCountProps = {
  path: string;
};

/** The count beside a navigation link, for the pages that have one. */
export function LinkCount({ path }: LinkCountProps) {
  if (path === ALERTS_PATH) return <UnreadCount />;
  if (path === SCHEDULES_PATH) return <ScheduleCount />;
  if (path === ACCOUNTS_PATH) return <ReviewCount />;
  return null;
}
