import { describe, expect, it } from 'vitest';

import { addMonths, vestedOn, vestingSchedule } from './vesting';

const fourYears = {
  start: '2024-01-15',
  months: 48,
  cliffMonths: 12,
  every: 1,
} as const;

describe('addMonths', () => {
  it('keeps the day, or takes the last day of a shorter month', () => {
    expect(addMonths('2024-01-15', 1)).toBe('2024-02-15');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2025-01-31', 1)).toBe('2025-02-28');
    expect(addMonths('2024-11-30', 3)).toBe('2025-02-28');
    expect(addMonths('2024-12-01', 12)).toBe('2025-12-01');
  });
});

describe('vestingSchedule', () => {
  it('vests a quarter at a one-year cliff, then monthly', () => {
    const points = vestingSchedule(4800, fourYears);
    expect(points[0]).toEqual({ date: '2025-01-15', vested: 1200 });
    expect(points[1]).toEqual({ date: '2025-02-15', vested: 1300 });
    expect(points).toHaveLength(37);
    expect(points.at(-1)).toEqual({ date: '2028-01-15', vested: 4800 });
  });

  it('rounds down each period, so the last one takes the remainder', () => {
    const points = vestingSchedule(1000, {
      start: '2024-01-01',
      months: 12,
      cliffMonths: 0,
      every: 3,
    });
    expect(points.map(p => p.vested)).toEqual([250, 500, 750, 1000]);
    const odd = vestingSchedule(10, {
      start: '2024-01-01',
      months: 36,
      cliffMonths: 0,
      every: 1,
    });
    // Months that round to the same total add no vest day.
    expect(odd.at(-1)?.vested).toBe(10);
    expect(new Set(odd.map(p => p.vested)).size).toBe(odd.length);
  });

  it('has no days without a schedule', () => {
    expect(vestingSchedule(500, null)).toEqual([]);
  });
});

describe('vestedOn', () => {
  it('counts nothing before the cliff and everything after the end', () => {
    const grant = { shares: 4800, vesting: fourYears };
    expect(vestedOn(grant, '2025-01-14')).toBe(0);
    expect(vestedOn(grant, '2025-01-15')).toBe(1200);
    expect(vestedOn(grant, '2026-12-17')).toBe(3500);
    expect(vestedOn(grant, '2030-01-01')).toBe(4800);
  });

  it('counts shares owned outright from the start', () => {
    expect(vestedOn({ shares: 250, vesting: null }, '2020-01-01')).toBe(250);
  });
});
