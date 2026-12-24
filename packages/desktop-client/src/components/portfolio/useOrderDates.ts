import * as monthUtils from '@actual-app/core/shared/months';

import { useLocale } from '#hooks/useLocale';

/** How the trade log writes its days and times, in the viewer's language. */
export function useOrderDates() {
  const locale = useLocale();
  return {
    /** `2026-12-31` as "Dec 31". */
    formatDay: (date: string) => monthUtils.format(date, 'MMM d', locale),
    /** An ISO time as "Dec 21, 10:10 AM", in the viewer's time. */
    formatTime: (iso: string) =>
      monthUtils.format(new Date(iso), 'MMM d, h:mm a', locale),
  };
}
