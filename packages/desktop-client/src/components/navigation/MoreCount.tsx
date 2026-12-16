import { useUnreadAttention } from '#components/alerts/useUnreadAttention';
import { useScheduleAttention } from '#components/schedules/useScheduleAttention';

import { NavigationCount } from './NavigationCount';
import { ALERTS_PATH, SCHEDULES_PATH } from './navigationModel';
import type { NavigationLink } from './navigationModel';

type MoreCountProps = {
  /** The pages it stands for. */
  links: readonly NavigationLink[];
};

/** What needs attention on the pages behind "…" or the phone's More. */
export function MoreCount({ links }: MoreCountProps) {
  const unread = useUnreadAttention();
  const schedules = useScheduleAttention();
  const has = (path: string) => links.some(link => link.path === path);
  const shown = [
    ...(has(SCHEDULES_PATH) ? [schedules] : []),
    ...(has(ALERTS_PATH) ? [unread] : []),
  ].filter(({ count }) => count > 0);
  return (
    <NavigationCount
      count={shown.reduce((total, { count }) => total + count, 0)}
      label={shown.map(({ label }) => label).join('')}
    />
  );
}
