import { describe, expect, it } from 'vitest';

import { vestingPoints } from './vestingPoints';

const usd = (minor: string) => ({ code: 'USD', scale: 2, minor });

describe('vestingPoints', () => {
  it("splits the line at today, both halves meeting on today's value", () => {
    const points = vestingPoints(
      [
        { date: '2025-01-15', value: usd('100') },
        { date: '2026-01-15', value: usd('200') },
        { date: '2027-01-15', value: usd('300') },
      ],
      '2026-06-01',
    );
    expect(points.map(p => [p.date, p.past, p.future])).toEqual([
      ['2025-01-15', 100, null],
      ['2026-01-15', 200, null],
      ['2026-06-01', 200, 200],
      ['2027-01-15', null, 300],
    ]);
    expect(points.filter(p => p.isToday).map(p => p.date)).toEqual([
      '2026-06-01',
    ]);
  });

  it('starts today at nothing before anything has vested', () => {
    const points = vestingPoints(
      [{ date: '2027-01-15', value: usd('300') }],
      '2026-06-01',
    );
    expect(points[0]).toMatchObject({ value: 0, past: 0, future: 0 });
  });
});
