import * as monthUtils from '@actual-app/core/shared/months';
import type { MarketIntraday } from '@actual-app/core/types/models';

import type { ChartAxis } from './ValueChart';

/** Each whole hour of the viewer's clock inside a session, as a time. */
function wholeHours(opensAt: string, closesAt: string): number[] {
  const hour = new Date(opensAt);
  hour.setMinutes(0, 0, 0);
  const hours: number[] = [];
  const end = Date.parse(closesAt);
  for (let at = hour.getTime() + 60 * 60_000; at <= end; at += 60 * 60_000) {
    hours.push(at);
  }
  return hours;
}

/**
 * The axis of the sessions drawn, put end to end: a tick each hour of one
 * session, in the viewer's own time, or at the opening of each of five,
 * with a line where one session ends and the next begins.
 */
export function sessionAxis(
  intraday: Pick<MarketIntraday, 'intervalMinutes' | 'sessions'>,
  slots: number,
  positions: readonly number[],
  locale: Parameters<typeof monthUtils.format>[2],
  isNarrow: boolean,
): ChartAxis {
  const size = intraday.intervalMinutes * 60_000;
  const isOneSession = intraday.sessions.length === 1;
  const ticks = isOneSession
    ? wholeHours(intraday.sessions[0].opensAt, intraday.sessions[0].closesAt)
        .filter((_, index) => !isNarrow || index % 2 === 1)
        .map(at => ({
          at: (at - Date.parse(intraday.sessions[0].opensAt)) / size,
          label: monthUtils.format(new Date(at), 'h a', locale),
        }))
    : intraday.sessions.map((session, index) => ({
        at: index * slots,
        label: monthUtils.format(new Date(session.opensAt), 'EEE d', locale),
      }));
  return {
    positions,
    domain: [0, intraday.sessions.length * slots],
    ticks,
    dividers: intraday.sessions.slice(1).map((_, index) => (index + 1) * slots),
    pointLabel: point =>
      monthUtils.format(
        new Date(point.date),
        isOneSession ? 'h:mm a' : 'EEE MMM d, h:mm a',
        locale,
      ),
  };
}
