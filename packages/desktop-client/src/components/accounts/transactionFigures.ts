import type { DayFigures } from '@actual-app/core/server/transactions/figures';

type Figures = Omit<DayFigures, 'date'>;

/** Every day's figures as one. */
export function addUpDays(days: readonly DayFigures[]): Figures {
  const sum = (key: keyof Figures) =>
    days.reduce((total, day) => total + day[key], 0);
  return {
    count: sum('count'),
    out: sum('out'),
    in: sum('in'),
    transfers: sum('transfers'),
    starting: sum('starting'),
    revalued: sum('revalued'),
  };
}

/** How much the days' transactions changed the balance. */
export function changeOf(days: readonly DayFigures[]): number {
  const total = addUpDays(days);
  return (
    total.out + total.in + total.transfers + total.starting + total.revalued
  );
}
