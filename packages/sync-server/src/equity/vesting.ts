import type {
  EquityGrantInput,
  EquityVesting,
  EquityVestPoint,
} from '@actual-app/core/types/models';

// Vesting worked out from a grant's schedule. Pure: no clock, no storage.
// Dates are calendar days (YYYY-MM-DD).

function parts(day: string) {
  const [year, month, date] = day.split('-').map(Number);
  return { year, month, date };
}

/**
 * `day` plus `months` calendar months. A day the month does not have is its
 * last day: January 31 plus one month is February 28 (or 29).
 */
export function addMonths(day: string, months: number): string {
  const { year, month, date } = parts(day);
  const index = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12) + 1;
  const last = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(nextYear).padStart(4, '0')}-${pad(nextMonth)}-${pad(Math.min(date, last))}`;
}

/**
 * Shares vested after `periods` of `months / every` periods: the whole
 * shares of that fraction, rounded down, so the last period takes what the
 * rounding left.
 */
function vestedAfter(shares: number, periods: number, total: number) {
  return Number((BigInt(shares) * BigInt(periods)) / BigInt(total));
}

/**
 * Every day shares vest and the total vested after it, in order. A cliff
 * vests all the periods before it at once. Empty without a schedule.
 */
export function vestingSchedule(
  shares: number,
  vesting: EquityVesting | null,
): EquityVestPoint[] {
  if (vesting === null || shares === 0) return [];
  const total = vesting.months / vesting.every;
  const points: EquityVestPoint[] = [];
  for (let period = 1; period <= total; period++) {
    const elapsed = period * vesting.every;
    if (elapsed < vesting.cliffMonths) continue;
    const vested = vestedAfter(shares, period, total);
    const previous = points.at(-1)?.vested ?? 0;
    if (vested === previous) continue;
    points.push({ date: addMonths(vesting.start, elapsed), vested });
  }
  return points;
}

/** Shares vested by the end of `day`. Shares with no schedule are all vested. */
export function vestedOn(
  grant: Pick<EquityGrantInput, 'shares' | 'vesting'>,
  day: string,
): number {
  if (grant.vesting === null) return grant.shares;
  let vested = 0;
  for (const point of vestingSchedule(grant.shares, grant.vesting)) {
    if (point.date > day) break;
    vested = point.vested;
  }
  return vested;
}
